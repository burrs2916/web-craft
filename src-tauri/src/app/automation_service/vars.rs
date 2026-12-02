//! 步骤间数据流：产物抽取、变量上下文与 {{var}} 渲染（账本 §7.1 P5-2）。
//!
//! 全部为纯函数（不触 DB/SSH），单测可全分支覆盖：
//! - 变量键统一为 `{step_id}.{name}`；执行成功的步骤自动注入内置键
//!   `stdout` / `stderr` / `exit_code`，具名 outputs 在此基础上叠加；
//! - `inputs.as_name` 提供别名（把 `{from_step}.{key}` 复制为 `{{as_name}}`）；
//! - 渲染复用 [`crate::plugins::engine::template::render_template`] 的 `{{key}}` 语义，
//!   与运维脚本参数化同一套模板引擎，不另造第二套语法。

use super::*;
use serde_json::Value;
use crate::core::automation::{OutputSource, RunCheckpoint, StepOutput};

/// 产物抽取结果：成功产物 + 错误清单（仅 lenient=false 的定义失败才产生错误）。
pub(super) struct Extracted {
    pub outputs: HashMap<String, String>,
    pub errors: Vec<String>,
}

/// 点路径读取 JSON：`data.url`、数组用数字段 `items.0.id`。空路径 = 整份文档。
pub(super) fn json_dot_path<'a>(root: &'a Value, path: &str) -> Option<&'a Value> {
    let path = path.trim();
    if path.is_empty() {
        return Some(root);
    }
    let mut cur = root;
    for seg in path.split('.') {
        if seg.is_empty() {
            continue;
        }
        cur = match cur {
            Value::Object(map) => map.get(seg)?,
            Value::Array(arr) => {
                let idx: usize = seg.parse().ok()?;
                arr.get(idx)?
            }
            _ => return None,
        };
    }
    Some(cur)
}

/// JSON 值 → 字符串（string 原样，其余紧凑序列化）。
pub(super) fn value_to_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

/// 按步骤 outputs 定义，从执行结果抽出具名产物。
/// json 源解析失败：lenient（默认）跳过该产物；非 lenient 记错（由调用方判步骤失败）。
pub(super) fn extract_outputs(defs: &[StepOutput], out: &AttemptOutcome) -> Extracted {
    let mut outputs: HashMap<String, String> = HashMap::new();
    let mut errors: Vec<String> = Vec::new();
    if defs.is_empty() {
        return Extracted { outputs, errors };
    }
    let parsed_json: Option<Value> = if defs.iter().any(|d| d.source == OutputSource::Json) {
        serde_json::from_str::<Value>(&out.stdout).ok()
    } else {
        None
    };
    for def in defs {
        let name = def.name.trim().to_string();
        if name.is_empty() {
            continue;
        }
        let raw: Option<String> = match def.source {
            OutputSource::Stdout => Some(out.stdout.clone()),
            OutputSource::Stderr => Some(out.stderr.clone()),
            OutputSource::ExitCode => out.exit_code.map(|c| c.to_string()),
            OutputSource::Json => parsed_json
                .as_ref()
                .and_then_json_path(def.path.as_deref_or_empty()),
        };
        match raw {
            Some(v) => {
                let v = if def.trim { v.trim().to_string() } else { v };
                outputs.insert(name, v);
            }
            None => {
                let msg = format!("产物「{}」抽取失败（source={:?} path={:?}）", name, def.source, def.path);
                if def.lenient {
                    tracing::debug!("[automation] {}", msg);
                } else {
                    errors.push(msg);
                }
            }
        }
    }
    Extracted { outputs, errors }
}

/// 小工具：Option<String> 取 &str，空值给 ""。
trait DerefOrEmpty {
    fn as_deref_or_empty(&self) -> &str;
}
impl DerefOrEmpty for Option<String> {
    fn as_deref_or_empty(&self) -> &str {
        self.as_deref().unwrap_or("")
    }
}

/// json 源：从已解析文档按路径取值并转字符串。
trait AndThenJsonPath {
    fn and_then_json_path(self, path: &str) -> Option<String>;
}
impl<'a> AndThenJsonPath for Option<&'a Value> {
    fn and_then_json_path(self, path: &str) -> Option<String> {
        self.and_then(|root| json_dot_path(root, path)).map(value_to_string)
    }
}

/// 变量键：`{step_id}.{name}`。
pub(super) fn var_key(step_id: &str, name: &str) -> String {
    format!("{}.{}", step_id, name)
}

/// 步骤成功后注入内置变量（stdout/stderr/exit_code）+ 具名产物。
pub(super) fn inject_step_vars(
    vars: &mut HashMap<String, String>,
    step_id: &str,
    out: &AttemptOutcome,
    named: &HashMap<String, String>,
) {
    vars.insert(var_key(step_id, "stdout"), out.stdout.clone());
    vars.insert(var_key(step_id, "stderr"), out.stderr.clone());
    if let Some(c) = out.exit_code {
        vars.insert(var_key(step_id, "exit_code"), c.to_string());
    }
    for (k, v) in named {
        vars.insert(var_key(step_id, k), v.clone());
    }
}

/// 渲染前的参数对象：内置 vars + inputs 别名。
pub(super) fn build_template_params(step: &TaskStep, vars: &HashMap<String, String>) -> Value {
    let mut map = serde_json::Map::new();
    for (k, v) in vars {
        map.insert(k.clone(), Value::String(v.clone()));
    }
    for input in &step.inputs {
        let src_key = var_key(&input.from_step, &input.key);
        if let Some(v) = vars.get(&src_key) {
            let alias = input
                .as_name
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());
            if let Some(a) = alias {
                map.entry(a.to_string()).or_insert_with(|| Value::String(v.clone()));
            }
        }
    }
    Value::Object(map)
}

/// 用变量上下文渲染步骤的可执行字段（模板引擎与运维脚本同一套）。
/// 返回渲染后的步骤副本；无变量时零改动（老任务行为不变）。
pub(super) fn render_step(step: &TaskStep, vars: &HashMap<String, String>) -> TaskStep {
    let mut s = step.clone();
    if vars.is_empty() && s.inputs.is_empty() {
        return s;
    }
    let params = build_template_params(step, vars);
    let mut render = |field: &mut Option<String>| {
        if let Some(text) = field.as_ref() {
            if text.contains("{{") {
                let (rendered, _used) = crate::plugins::engine::template::render_template(text, &params);
                *field = Some(rendered);
            }
        }
    };
    render(&mut s.command);
    render(&mut s.local_path);
    render(&mut s.remote_path);
    render(&mut s.http_url);
    render(&mut s.http_body);
    render(&mut s.http_headers);
    s
}

/// 续跑：把检查点里的产物快照种回变量上下文。
pub(super) fn vars_from_checkpoint(cp: &RunCheckpoint) -> HashMap<String, String> {
    let mut vars = HashMap::new();
    for (step_id, outputs) in &cp.outputs {
        for (name, value) in outputs {
            vars.insert(var_key(step_id, name), value.clone());
        }
    }
    vars
}

/// 落检查点时，从全局 vars 里过滤出属于某步骤的产物（去掉 `step_id.` 前缀还原成 name→value）。
pub(super) fn snapshot_step_vars(vars: &HashMap<String, String>, step_id: &str) -> HashMap<String, String> {
    let prefix = var_key(step_id, "");
    vars.iter()
        .filter(|(k, _)| k.starts_with(&prefix))
        .map(|(k, v)| (k[prefix.len()..].to_string(), v.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::automation::{StepInput, StepType};

    fn outcome(stdout: &str, stderr: &str, code: Option<i32>) -> AttemptOutcome {
        AttemptOutcome {
            ok: true,
            exit_code: code,
            stdout: stdout.to_string(),
            stderr: stderr.to_string(),
            assertion_passed: None,
        }
    }

    fn def(name: &str, source: OutputSource, path: Option<&str>) -> StepOutput {
        StepOutput {
            name: name.to_string(),
            source,
            path: path.map(|p| p.to_string()),
            trim: true,
            lenient: true,
        }
    }

    #[test]
    fn extracts_stdout_stderr_exit_code() {
        let out = outcome("v1.2.3\n", "warn", Some(0));
        let defs = vec![
            def("ver", OutputSource::Stdout, None),
            def("log", OutputSource::Stderr, None),
            def("code", OutputSource::ExitCode, None),
        ];
        let got = extract_outputs(&defs, &out);
        assert_eq!(got.outputs["ver"], "v1.2.3"); // trim 掉尾随换行
        assert_eq!(got.outputs["log"], "warn");
        assert_eq!(got.outputs["code"], "0");
        assert!(got.errors.is_empty());
    }

    #[test]
    fn json_dot_path_reads_nested_and_arrays() {
        let v: Value =
            serde_json::from_str(r#"{"data":{"url":"https://x"},"items":[{"id":7}]}"#).unwrap();
        assert_eq!(json_dot_path(&v, "data.url").map(value_to_string).unwrap(), "https://x");
        assert_eq!(json_dot_path(&v, "items.0.id").map(value_to_string).unwrap(), "7");
        assert!(json_dot_path(&v, "data.missing").is_none());
        assert!(json_dot_path(&v, "items.9.id").is_none());
        // 空路径 = 整份文档
        assert!(json_dot_path(&v, "").is_some());
    }

    #[test]
    fn json_output_tolerates_dirty_stdout_when_lenient() {
        let out = outcome("not-json", "", Some(0));
        let got = extract_outputs(&[def("x", OutputSource::Json, Some("a.b"))], &out);
        assert!(got.outputs.is_empty());
        assert!(got.errors.is_empty()); // lenient → 静默跳过
        let strict = extract_outputs(
            &[StepOutput { lenient: false, ..def("x", OutputSource::Json, Some("a.b")) }],
            &out,
        );
        assert_eq!(strict.errors.len(), 1); // 非 lenient → 记错，由 runner 判步骤失败
    }

    #[test]
    fn render_step_replaces_vars_and_aliases() {
        let mut vars = HashMap::new();
        vars.insert(var_key("s1", "stdout"), "10.0.0.8".to_string());
        vars.insert(var_key("s1", "ver"), "2.1".to_string());
        let step = TaskStep {
            id: "s2".into(),
            name: "部署到探测出的主机".into(),
            step_type: StepType::RemoteExec,
            command: Some("echo deploy {{ip}} on {{s1.ver}}".into()),
            inputs: vec![StepInput {
                from_step: "s1".into(),
                key: "stdout".into(),
                as_name: Some("ip".into()),
            }],
            ..Default::default()
        };
        let rendered = render_step(&step, &vars);
        assert_eq!(rendered.command.unwrap(), "echo deploy 10.0.0.8 on 2.1");
    }

    #[test]
    fn render_step_is_noop_without_placeholders() {
        let mut vars = HashMap::new();
        vars.insert(var_key("s1", "stdout"), "x".to_string());
        let step = TaskStep {
            id: "s2".into(),
            name: "n".into(),
            step_type: StepType::RemoteExec,
            command: Some("plain command".into()),
            ..Default::default()
        };
        let rendered = render_step(&step, &vars);
        assert_eq!(rendered.command.unwrap(), "plain command");
    }

    #[test]
    fn checkpoint_seeds_vars_for_resume() {
        let mut cp = RunCheckpoint::default();
        cp.outputs
            .insert("s1".into(), HashMap::from([("ver".to_string(), "9.9".to_string())]));
        let vars = vars_from_checkpoint(&cp);
        assert_eq!(vars[&var_key("s1", "ver")], "9.9");
    }
}
