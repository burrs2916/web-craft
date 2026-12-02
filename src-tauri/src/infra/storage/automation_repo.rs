//! Storage for automation tasks and their run history (docs/automation-ops-plan.md §9).

use crate::core::automation::{
    now_ms, run_run_status, truncate_io, AutomationTask, TaskRun, TaskRunDailyStat,
    TaskRunStats, TaskRunStep,
};
use crate::core::error::Result;
use crate::infra::storage::database::Database;

const IO_HEAD: usize = 16 * 1024;
const IO_TAIL: usize = 16 * 1024;

const TASK_COLUMNS: &str =
    "id, name, description, connection_ids_json, steps_json, retry_json, notify, \
     run_on_startup, permission_mode, last_run_at, enabled, created_at, updated_at, \
     schedule_kind, schedule_interval_secs, schedule_at_minute, reverse_job_id";

fn row_to_task(row: &rusqlite::Row) -> rusqlite::Result<AutomationTask> {
    let connection_ids_json: String = row.get(3)?;
    let steps_json: String = row.get(4)?;
    let retry_json: Option<String> = row.get(5)?;
    Ok(AutomationTask {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        connection_ids: serde_json::from_str(&connection_ids_json).unwrap_or_default(),
        steps: serde_json::from_str(&steps_json).unwrap_or_default(),
        retry: retry_json
            .filter(|s| !s.is_empty())
            .and_then(|s| serde_json::from_str(&s).ok()),
        notify: row.get::<_, i64>(6)? != 0,
        run_on_startup: row.get::<_, i64>(7)? != 0,
        enabled: row.get::<_, i64>(10)? != 0,
        last_run_at: row.get(9)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
        schedule_kind: row.get::<_, String>(13).unwrap_or_default(),
        schedule_interval_secs: row.get::<_, i64>(14).unwrap_or(0).max(0) as u64,
        schedule_at_minute: row.get::<_, i64>(15).unwrap_or(0).max(0) as u32,
        reverse_job_id: row.get::<_, String>(16).unwrap_or_default(),
        next_run_at: None,
        last_run_status: None,
    })
}

fn bind_task(task: &AutomationTask) -> rusqlite::Result<Vec<rusqlite::types::Value>> {
    let steps_json = serde_json::to_string(&task.steps)
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    let conn_json = serde_json::to_string(&task.connection_ids)
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    let retry_json = task
        .retry
        .as_ref()
        .and_then(|r| serde_json::to_string(r).ok());
    Ok(vec![
        rusqlite::types::Value::Text(task.id.clone()),
        rusqlite::types::Value::Text(task.name.clone()),
        rusqlite::types::Value::Text(task.description.clone()),
        rusqlite::types::Value::Text(conn_json),
        rusqlite::types::Value::Text(steps_json),
        rusqlite::types::Value::Text(retry_json.unwrap_or_default()),
        rusqlite::types::Value::Integer(task.notify as i64),
        rusqlite::types::Value::Integer(task.run_on_startup as i64),
        rusqlite::types::Value::Text("Manual".to_string()),
        rusqlite::types::Value::Integer(task.last_run_at.unwrap_or_default()),
        rusqlite::types::Value::Integer(task.enabled as i64),
        rusqlite::types::Value::Integer(task.created_at),
        rusqlite::types::Value::Integer(task.updated_at),
        rusqlite::types::Value::Text(task.schedule_kind.clone()),
        rusqlite::types::Value::Integer(task.schedule_interval_secs as i64),
        rusqlite::types::Value::Integer(task.schedule_at_minute as i64),
        rusqlite::types::Value::Text(task.reverse_job_id.clone()),
    ])
}

pub struct AutomationTaskRepo;

impl AutomationTaskRepo {
    pub fn insert(db: &Database, task: &AutomationTask) -> Result<()> {
        let conn = db.conn();
        let p = bind_task(task)?;
        conn.execute(
            &format!(
                "INSERT INTO automation_tasks ({}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                TASK_COLUMNS
            ),
            rusqlite::params_from_iter(p),
        )?;
        Ok(())
    }

    pub fn update(db: &Database, task: &AutomationTask) -> Result<usize> {
        let conn = db.conn();
        let p = bind_task(task)?;
        let n = conn.execute(
            "UPDATE automation_tasks SET name=?2, description=?3, connection_ids_json=?4, \
             steps_json=?5, retry_json=?6, notify=?7, run_on_startup=?8, enabled=?11, \
             schedule_kind=?14, schedule_interval_secs=?15, schedule_at_minute=?16, \
             reverse_job_id=?17, updated_at=?13 WHERE id=?1",
            rusqlite::params_from_iter(p),
        )?;
        Ok(n)
    }

    pub fn get_by_id(db: &Database, id: &str) -> Result<Option<AutomationTask>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT {} FROM automation_tasks WHERE id = ?1",
            TASK_COLUMNS
        ))?;
        let mut rows = stmt.query([id])?;
        match rows.next()? {
            Some(row) => Ok(Some(row_to_task(row)?)),
            None => Ok(None),
        }
    }

    pub fn list(db: &Database) -> Result<Vec<AutomationTask>> {
        let conn = db.conn();
        let mut stmt =
            conn.prepare(&format!("SELECT {} FROM automation_tasks ORDER BY updated_at DESC", TASK_COLUMNS))?;
        let rows = stmt.query([])?;
        let mut out = Vec::new();
        let mut rows = rows;
        while let Some(row) = rows.next()? {
            out.push(row_to_task(row)?);
        }
        // 批量填充最近运行状态（复用当前已持有的 conn：
        // std::sync::Mutex 不可重入，二次 db.conn() 会同线程自死锁）
        if !out.is_empty() {
            let status_map = Self::latest_run_statuses(&conn)?;
            for task in out.iter_mut() {
                if let Some(s) = status_map.get(&task.id) {
                    task.last_run_status = Some(s.clone());
                }
            }
        }
        Ok(out)
    }

    /// 返回每个任务最近一次运行的状态，用于列表页快速展示。
    fn latest_run_statuses(conn: &rusqlite::Connection) -> Result<std::collections::HashMap<String, String>> {
        // 用 SQLite 的窗口函数思路：对每个 task_id 取 started_at 最大的那条。
        // 为兼容旧版 SQLite，用关联子查询实现。
        let mut stmt = conn.prepare(
            "SELECT r.task_id, r.status FROM task_runs r WHERE r.started_at = \
             (SELECT MAX(started_at) FROM task_runs WHERE task_id = r.task_id)"
        )?;
        let mut rows = stmt.query([])?;
        let mut map = std::collections::HashMap::new();
        while let Some(row) = rows.next()? {
            let task_id: String = row.get(0)?;
            let status: String = row.get(1)?;
            map.insert(task_id, status);
        }
        Ok(map)
    }

    pub fn delete(db: &Database, id: &str) -> Result<usize> {
        let conn = db.conn();
        Ok(conn.execute("DELETE FROM automation_tasks WHERE id = ?1", [id])?)
    }

    pub fn set_enabled(db: &Database, id: &str, enabled: bool) -> Result<usize> {
        let conn = db.conn();
        Ok(conn.execute(
            "UPDATE automation_tasks SET enabled = ?2, updated_at = ?3 WHERE id = ?1",
            rusqlite::params![id, enabled as i64, now_ms()],
        )?)
    }

    pub fn touch_last_run(db: &Database, id: &str, at: i64) -> Result<usize> {
        let conn = db.conn();
        Ok(conn.execute(
            "UPDATE automation_tasks SET last_run_at = ?2, updated_at = ?2 WHERE id = ?1",
            rusqlite::params![id, at],
        )?)
    }
}

const RUN_COLUMNS: &str =
    "id, task_id, trigger_type, connection_id, status, started_at, finished_at, duration_ms, error_summary, \
     checkpoint_json, resumed_from";

fn row_to_run(row: &rusqlite::Row) -> rusqlite::Result<TaskRun> {
    Ok(TaskRun {
        id: row.get(0)?,
        task_id: row.get(1)?,
        trigger_type: row.get(2)?,
        connection_id: row.get(3)?,
        status: row.get(4)?,
        started_at: row.get(5)?,
        finished_at: row.get(6)?,
        duration_ms: row.get(7)?,
        error_summary: row.get(8)?,
        // v18 新列：老库未迁移/NULL 时安全回退（列在 SELECT 里恒存在，值可能为 NULL）
        checkpoint_json: row.get::<_, Option<String>>(9).ok().flatten().unwrap_or_default(),
        resumed_from: row.get::<_, Option<String>>(10).ok().flatten(),
    })
}

fn bind_run(run: &TaskRun) -> Vec<rusqlite::types::Value> {
    vec![
        rusqlite::types::Value::Text(run.id.clone()),
        rusqlite::types::Value::Text(run.task_id.clone()),
        rusqlite::types::Value::Text(run.trigger_type.clone()),
        rusqlite::types::Value::Text(run.connection_id.clone().unwrap_or_default()),
        rusqlite::types::Value::Text(run.status.clone()),
        rusqlite::types::Value::Integer(run.started_at),
        match run.finished_at {
            Some(v) => rusqlite::types::Value::Integer(v),
            None => rusqlite::types::Value::Null,
        },
        match run.duration_ms {
            Some(v) => rusqlite::types::Value::Integer(v),
            None => rusqlite::types::Value::Null,
        },
        rusqlite::types::Value::Text(run.error_summary.clone()),
        rusqlite::types::Value::Text(run.checkpoint_json.clone()),
        match run.resumed_from.clone() {
            Some(v) => rusqlite::types::Value::Text(v),
            None => rusqlite::types::Value::Null,
        },
    ]
}

pub struct TaskRunRepo;

impl TaskRunRepo {
    pub fn insert_run(db: &Database, run: &TaskRun) -> Result<()> {
        let conn = db.conn();
        let p = bind_run(run);
        conn.execute(
            &format!(
                "INSERT INTO task_runs ({}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
                RUN_COLUMNS
            ),
            rusqlite::params_from_iter(p),
        )?;
        Ok(())
    }

    pub fn finish_run(
        db: &Database,
        id: &str,
        status: &str,
        finished_at: i64,
        duration_ms: i64,
        error_summary: &str,
    ) -> Result<()> {
        let conn = db.conn();
        conn.execute(
            "UPDATE task_runs SET status=?2, finished_at=?3, duration_ms=?4, error_summary=?5 WHERE id=?1",
            rusqlite::params![id, status, finished_at, duration_ms, error_summary],
        )?;
        Ok(())
    }

    /// 列表查询：支持任务/状态/触发方式筛选与偏移分页。
    /// `limit == 0` 视为默认 50，上限 500。
    pub fn list_runs(
        db: &Database,
        task_id: Option<&str>,
        status: Option<&str>,
        trigger: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<TaskRun>> {
        let conn = db.conn();
        let limit = if limit == 0 { 50 } else { limit.min(500) };
        let mut sql = format!("SELECT {} FROM task_runs WHERE 1=1", RUN_COLUMNS);
        let mut params: Vec<rusqlite::types::Value> = Vec::new();
        if let Some(tid) = task_id {
            params.push(rusqlite::types::Value::Text(tid.to_string()));
            sql.push_str(&format!(" AND task_id = ?{}", params.len()));
        }
        if let Some(s) = status {
            params.push(rusqlite::types::Value::Text(s.to_string()));
            sql.push_str(&format!(" AND status = ?{}", params.len()));
        }
        if let Some(tg) = trigger {
            params.push(rusqlite::types::Value::Text(tg.to_string()));
            sql.push_str(&format!(" AND trigger_type = ?{}", params.len()));
        }
        sql.push_str(" ORDER BY started_at DESC");
        params.push(rusqlite::types::Value::Integer(limit as i64));
        sql.push_str(&format!(" LIMIT ?{}", params.len()));
        params.push(rusqlite::types::Value::Integer(offset as i64));
        sql.push_str(&format!(" OFFSET ?{}", params.len()));

        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query(rusqlite::params_from_iter(params))?;
        let mut out = Vec::new();
        let mut rows = rows;
        while let Some(row) = rows.next()? {
            out.push(row_to_run(row)?);
        }
        Ok(out)
    }

    pub fn get_run(db: &Database, id: &str) -> Result<Option<TaskRun>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT {} FROM task_runs WHERE id = ?1",
            RUN_COLUMNS
        ))?;
        let mut rows = stmt.query([id])?;
        match rows.next()? {
            Some(row) => Ok(Some(row_to_run(row)?)),
            None => Ok(None),
        }
    }

    /// 删除一次运行及其所有步骤。返回删除的运行数（0 或 1）。
    pub fn delete_run(db: &Database, id: &str) -> Result<usize> {
        let conn = db.conn();
        conn.execute("DELETE FROM task_run_steps WHERE run_id = ?1", [id])?;
        let n = conn.execute("DELETE FROM task_runs WHERE id = ?1", [id])?;
        Ok(n)
    }

    /// 批量删除运行历史：`task_id` 为 None 时清空全部，否则只清该任务的历史。
    /// 步骤表按 run_id 关联，删完运行后清掉孤儿步骤。
    pub fn clear_runs(db: &Database, task_id: Option<&str>) -> Result<usize> {
        let conn = db.conn();
        let n = match task_id {
            Some(id) => conn.execute("DELETE FROM task_runs WHERE task_id = ?1", [id])?,
            None => conn.execute("DELETE FROM task_runs", [])?,
        };
        conn.execute(
            "DELETE FROM task_run_steps WHERE run_id NOT IN (SELECT id FROM task_runs)",
            [],
        )?;
        Ok(n)
    }

    pub fn insert_step(db: &Database, step: &TaskRunStep) -> Result<()> {
        let conn = db.conn();
        let p = bind_step(step);
        conn.execute(
            "INSERT INTO task_run_steps \
             (id, run_id, step_index, step_id, step_type, command_rendered, status, exit_code, \
              stdout, stderr, assertion_passed, attempt, duration_ms, outputs_json) \
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
            rusqlite::params_from_iter(p),
        )?;
        Ok(())
    }

    /// 运行中持续回写检查点（每完成一步一次 UPDATE；SQLite 单行写，代价可忽略）。
    pub fn update_checkpoint(db: &Database, run_id: &str, checkpoint_json: &str) -> Result<()> {
        let conn = db.conn();
        conn.execute(
            "UPDATE task_runs SET checkpoint_json = ?2 WHERE id = ?1",
            rusqlite::params![run_id, checkpoint_json],
        )?;
        Ok(())
    }

    /// 启动自愈：进程崩溃/强退时停在 running 的运行置为 interrupted（对齐
    /// agent_repo::reset_running_to_interrupted 的做法），使其进入"可续跑"语义。
    /// 返回处理的运行条数。运行中残留的 running 步骤行同步置 interrupted。
    pub fn reset_running_to_interrupted(db: &Database) -> Result<usize> {
        let conn = db.conn();
        let now = now_ms();
        let steps = conn.execute(
            "UPDATE task_run_steps SET status = 'interrupted' \
             WHERE status = 'running' \
               AND run_id IN (SELECT id FROM task_runs WHERE status = 'running')",
            [],
        )?;
        let runs = conn.execute(
            "UPDATE task_runs SET status = 'interrupted', finished_at = ?1, \
             error_summary = CASE WHEN error_summary = '' \
                 THEN '应用退出时运行未结束（已保留检查点，可续跑）' ELSE error_summary END \
             WHERE status = 'running'",
            rusqlite::params![now],
        )?;
        tracing::info!(
            "[automation] 启动自愈：{} 条运行置 interrupted（{} 条步骤行同步）",
            runs,
            steps
        );
        Ok(runs)
    }

    /// 更新步骤行结果（步骤先以 running 状态落库，执行完回填真实结果、耗时与具名产物）。
    #[allow(clippy::too_many_arguments)]
    pub fn update_step_result(
        db: &Database,
        id: &str,
        status: &str,
        exit_code: Option<i32>,
        stdout: &str,
        stderr: &str,
        assertion_passed: Option<bool>,
        attempt: i64,
        duration_ms: i64,
        outputs_json: &str,
    ) -> Result<()> {
        let conn = db.conn();
        conn.execute(
            "UPDATE task_run_steps SET status=?2, exit_code=?3, stdout=?4, stderr=?5, \
             assertion_passed=?6, attempt=?7, duration_ms=?8, outputs_json=?9 WHERE id=?1",
            rusqlite::params![
                id,
                status,
                exit_code,
                truncate_io(stdout, IO_HEAD, IO_TAIL),
                truncate_io(stderr, IO_HEAD, IO_TAIL),
                assertion_passed,
                attempt,
                duration_ms,
                outputs_json
            ],
        )?;
        Ok(())
    }

    /// 历史保留策略：删除 `keep_days` 天之前的运行，且每任务只保留最近 `per_task_keep` 条。
    /// 返回 (删除的运行数, 删除的步骤数)。步骤行的 stdout/stderr 较大，是膨胀的主要来源。
    pub fn prune(db: &Database, keep_days: i64, per_task_keep: i64) -> Result<(usize, usize)> {
        let conn = db.conn();
        let cutoff = now_ms() - keep_days.saturating_mul(86_400_000);
        // 待删除的运行：超期 或 每任务条数超出上限（窗口函数需 SQLite ≥ 3.25）
        let ids: Vec<String> = {
            let mut stmt = conn.prepare(
                "SELECT id FROM task_runs WHERE started_at < ?1 \
                 UNION \
                 SELECT id FROM ( \
                   SELECT id, ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY started_at DESC) AS rn \
                   FROM task_runs \
                 ) WHERE rn > ?2",
            )?;
            let rows = stmt.query_map(
                rusqlite::params![cutoff, per_task_keep],
                |row| row.get::<_, String>(0),
            )?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        if ids.is_empty() {
            return Ok((0, 0));
        }
        let mut steps_removed = 0usize;
        let mut runs_removed = 0usize;
        for id in &ids {
            steps_removed += conn.execute(
                "DELETE FROM task_run_steps WHERE run_id = ?1",
                rusqlite::params![id],
            )?;
            runs_removed += conn.execute(
                "DELETE FROM task_runs WHERE id = ?1",
                rusqlite::params![id],
            )?;
        }
        // 清理可能的孤儿步骤行（防御性）
        conn.execute(
            "DELETE FROM task_run_steps WHERE run_id NOT IN (SELECT id FROM task_runs)",
            [],
        )?;
        Ok((runs_removed, steps_removed))
    }

    pub fn get_steps(db: &Database, run_id: &str) -> Result<Vec<TaskRunStep>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(
            "SELECT id, run_id, step_index, step_id, step_type, command_rendered, status, exit_code, \
             stdout, stderr, assertion_passed, attempt, duration_ms, outputs_json \
             FROM task_run_steps WHERE run_id=?1 ORDER BY step_index ASC",
        )?;
        let rows = stmt.query([run_id])?;
        let mut out = Vec::new();
        let mut rows = rows;
        while let Some(row) = rows.next()? {
            out.push(row_to_step(row)?);
        }
        Ok(out)
    }

    /// 运行统计概览：总数、成功/失败/取消、平均耗时、最近 7 天分布。
    pub fn stats(db: &Database, task_id: Option<&str>) -> Result<TaskRunStats> {
        let conn = db.conn();
        let where_clause = if task_id.is_some() { "WHERE task_id = ?1" } else { "WHERE 1=1" };
        let mut params: Vec<&dyn rusqlite::ToSql> = Vec::new();
        if let Some(tid) = task_id.as_ref() {
            params.push(tid);
        }

        // 总数、成功、失败、取消、平均耗时
        let mut stmt = conn.prepare(&format!(
            "SELECT COUNT(*), \
             SUM(CASE WHEN status='success' THEN 1 ELSE 0 END), \
             SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END), \
             SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END), \
             COALESCE(AVG(duration_ms), 0) \
             FROM task_runs {}",
            where_clause
        ))?;
        let mut rows = stmt.query(rusqlite::params_from_iter(&params))?;
        let mut stats = TaskRunStats::default();
        if let Some(row) = rows.next()? {
            stats.total_runs = row.get(0)?;
            stats.success_runs = row.get::<_, Option<i64>>(1)?.unwrap_or(0);
            stats.failed_runs = row.get::<_, Option<i64>>(2)?.unwrap_or(0);
            stats.cancelled_runs = row.get::<_, Option<i64>>(3)?.unwrap_or(0);
            stats.avg_duration_ms = row.get::<_, f64>(4)? as i64;
        }

        // 最近 7 天：按日期分组
        let seven_days_ago = now_ms() - 7 * 24 * 3600 * 1000;
        let mut stmt2 = conn.prepare(&format!(
            "SELECT \
             date(started_at/1000, 'unixepoch', 'localtime') as d, \
             COUNT(*), \
             SUM(CASE WHEN status='success' THEN 1 ELSE 0 END), \
             SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) \
             FROM task_runs \
             WHERE started_at >= ? {} \
             GROUP BY d ORDER BY d ASC",
            if task_id.is_some() { "AND task_id = ?" } else { "" }
        ))?;
        let mut params2: Vec<&dyn rusqlite::ToSql> = vec![&seven_days_ago];
        if let Some(tid) = task_id.as_ref() {
            params2.push(tid);
        }
        let mut rows2 = stmt2.query(rusqlite::params_from_iter(&params2))?;
        let mut daily: Vec<TaskRunDailyStat> = Vec::new();
        while let Some(row) = rows2.next()? {
            daily.push(TaskRunDailyStat {
                date: row.get(0)?,
                total: row.get(1)?,
                success: row.get::<_, Option<i64>>(2)?.unwrap_or(0),
                failed: row.get::<_, Option<i64>>(3)?.unwrap_or(0),
            });
        }
        stats.last_7_days = daily;
        Ok(stats)
    }
}

fn bind_step(step: &TaskRunStep) -> Vec<rusqlite::types::Value> {
    vec![
        rusqlite::types::Value::Text(step.id.clone()),
        rusqlite::types::Value::Text(step.run_id.clone()),
        rusqlite::types::Value::Integer(step.step_index),
        rusqlite::types::Value::Text(step.step_id.clone()),
        rusqlite::types::Value::Text(step.step_type.clone()),
        rusqlite::types::Value::Text(truncate_io(&step.command_rendered, IO_HEAD, IO_TAIL)),
        rusqlite::types::Value::Text(step.status.clone()),
        match step.exit_code {
            Some(v) => rusqlite::types::Value::Integer(v as i64),
            None => rusqlite::types::Value::Null,
        },
        rusqlite::types::Value::Text(truncate_io(&step.stdout, IO_HEAD, IO_TAIL)),
        rusqlite::types::Value::Text(truncate_io(&step.stderr, IO_HEAD, IO_TAIL)),
        match step.assertion_passed {
            Some(v) => rusqlite::types::Value::Integer(v as i64),
            None => rusqlite::types::Value::Null,
        },
        rusqlite::types::Value::Integer(step.attempt),
        rusqlite::types::Value::Integer(step.duration_ms),
        rusqlite::types::Value::Text(step.outputs_json.clone()),
    ]
}

fn row_to_step(row: &rusqlite::Row) -> rusqlite::Result<TaskRunStep> {
    Ok(TaskRunStep {
        id: row.get(0)?,
        run_id: row.get(1)?,
        step_index: row.get(2)?,
        step_id: row.get(3)?,
        step_type: row.get(4)?,
        command_rendered: row.get(5)?,
        status: row.get(6)?,
        exit_code: row.get(7)?,
        stdout: row.get(8)?,
        stderr: row.get(9)?,
        assertion_passed: row
            .get::<_, Option<i64>>(10)?
            .map(|v| v != 0),
        attempt: row.get(11)?,
        duration_ms: row.get(12)?,
        outputs_json: row.get::<_, Option<String>>(13).ok().flatten().unwrap_or_default(),
    })
}

pub fn running_status() -> &'static str {
    run_run_status()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::storage::migrations;

    fn test_db() -> Database {
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        migrations::run_migrations(&mut conn).unwrap();
        Database::from_connection(conn)
    }

    // ---- 源码级判据的三个小解析器（只服务本锁，不进生产码） ----

    /// 顶层（括号/方括号/花括号嵌套为 0、字符串字面量之外）按逗号切分。
    fn split_top_level(s: &str) -> Vec<String> {
        let b = s.as_bytes();
        let mut out = Vec::new();
        let mut depth = 0i32;
        let mut in_str = false;
        let mut esc = false;
        let mut start = 0usize;
        let mut i = 0usize;
        while i < b.len() {
            let c = b[i];
            if in_str {
                if esc {
                    esc = false;
                } else if c == b'\\' {
                    esc = true;
                } else if c == b'"' {
                    in_str = false;
                }
            } else {
                match c {
                    b'"' => in_str = true,
                    b'(' | b'[' | b'{' => depth += 1,
                    b')' | b']' | b'}' => depth -= 1,
                    b',' if depth == 0 => {
                        out.push(s[start..i].to_string());
                        start = i + 1;
                    }
                    _ => {}
                }
            }
            i += 1;
        }
        out.push(s[start..].to_string());
        out
    }

    /// 对 `(` 之后的切片，返回配平 `)` 的字节位置（字符串字面量内的括号失明）。
    fn balanced_close(s: &str) -> Option<usize> {
        let b = s.as_bytes();
        let mut depth = 1i32;
        let mut in_str = false;
        let mut esc = false;
        for i in 0..b.len() {
            let c = b[i];
            if in_str {
                if esc {
                    esc = false;
                } else if c == b'\\' {
                    esc = true;
                } else if c == b'"' {
                    in_str = false;
                }
            } else {
                match c {
                    b'"' => in_str = true,
                    b'(' | b'[' | b'{' => depth += 1,
                    b')' | b']' | b'}' => {
                        depth -= 1;
                        if depth == 0 {
                            return Some(i);
                        }
                    }
                    _ => {}
                }
            }
        }
        None
    }

    /// 拼接一段码里所有 `"..."` 字符串字面量的内容（`\` 行接续在字节层被跳过，
    /// 不影响 `?N` 占位符判定；SQL 文本的 `?` 只可能出现在字面量内）。
    fn string_literals(s: &str) -> String {
        let b = s.as_bytes();
        let mut out = String::new();
        let mut i = 0usize;
        while i < b.len() {
            if b[i] == b'"' {
                let mut j = i + 1;
                let mut esc = false;
                loop {
                    if j >= b.len() {
                        break;
                    }
                    let c = b[j];
                    if esc {
                        esc = false;
                    } else if c == b'\\' {
                        esc = true;
                    } else if c == b'"' {
                        break;
                    }
                    j += 1;
                }
                out.push_str(&s[i + 1..j]);
                out.push('\n');
                i = j + 1;
            } else {
                i += 1;
            }
        }
        out
    }

    /// 第二参数位的实参个数。None = 动态计数（params_from_iter，判不了，豁免点名）；
    /// 认不出的新形态返回 Err，让锁红而不是悄悄失明。
    fn supplied_param_count(expr: &str) -> std::result::Result<Option<usize>, ()> {
        let t = expr.trim();
        if t.contains("params_from_iter") {
            return Ok(None);
        }
        if t == "[]" {
            return Ok(Some(0));
        }
        let l = if t.contains("params![") {
            match t.rfind('[') {
                Some(p) => p,
                None => return Err(()),
            }
        } else if t.starts_with('[') {
            0
        } else {
            return Err(());
        };
        let close = match balanced_close(&t[l + 1..]) {
            Some(rel) => l + 1 + rel,
            None => return Err(()),
        };
        let inner = &t[l + 1..close];
        let n = split_top_level(inner)
            .into_iter()
            .filter(|x| !x.trim().is_empty())
            .count();
        Ok(Some(n))
    }

    /// 源码级锁（r247 插队刀）：本文件每一处 `conn.execute` 的 SQL 占位符编号
    /// 与 params 实参个数必须一致。
    /// 死根：启动自愈第二条 UPDATE 用 `finished_at = ?2`，而 `params![now]` 只供 `?1`
    /// ⇒ rusqlite 按 `?N` 定参数个数，每次启动 bind 必红（debug.log 曾每启一条
    /// `[setup] 自动化启动自愈失败: Wrong number of parameters passed to query. Got 1, needed 2`），
    /// 且第一条 steps 表 UPDATE（空参）已先行提交 ⇒ 状态分裂：步骤行 interrupted、
    /// 运行行永远 running，「从检查点续跑」语义失效。
    /// rusqlite 语义：`?N` 编号制下 supplied 个数必须恰等于 max N —— 少 = 死根本型，
    /// 多 = 对称变体（Got N+1），两头都在这把锁的判据里。动态计数位（params_from_iter）
    /// 显式豁免并计数在案；认不出的调用形态 = 锁红，不许静默放过。
    #[test]
    fn every_static_execute_binds_exactly_its_placeholders() {
        let full = include_str!("automation_repo.rs");
        // 只裁生产段：测试模块自己会写出判据字面量，混进来就是自匹配
        let src = match full.find("#[cfg(test)]") {
            Some(cut) => &full[..cut],
            None => full,
        };
        let needle = "conn.execute(";
        let mut from = 0usize;
        let mut checked = 0usize;
        let mut dynamic = 0usize;
        while let Some(rel) = src[from..].find(needle) {
            let args_start = from + rel + needle.len();
            let close_rel = balanced_close(&src[args_start..])
                .unwrap_or_else(|| panic!("{} 处括号不配平", needle));
            let args = &src[args_start..args_start + close_rel];
            let line = src[..args_start].matches('\n').count() + 1;
            from = args_start + close_rel;

            let segs: Vec<String> = split_top_level(args)
                .into_iter()
                .map(|x| x.trim().to_string())
                .filter(|x| !x.is_empty())
                .collect();
            assert_eq!(
                segs.len(),
                2,
                "第 {} 行 conn.execute 期望两参（SQL + params），实得 {} 段——调用形态变了，先扩判据再落码",
                line,
                segs.len()
            );
            let supplied = supplied_param_count(&segs[1])
                .unwrap_or_else(|_| panic!("第 {} 行 params 形态认不出：{:?}（新增绑定方式请扩 supplied_param_count，不留判据盲区）", line, segs[1]));
            let supplied = match supplied {
                Some(n) => n,
                None => {
                    dynamic += 1;
                    continue;
                }
            };

            let sql = string_literals(&segs[0]);
            let sb = sql.as_bytes();
            let mut numbered: Vec<u32> = Vec::new();
            let mut bare = 0usize;
            let mut k = 0usize;
            while k < sb.len() {
                if sb[k] == b'?' {
                    let mut m = k + 1;
                    while m < sb.len() && sb[m].is_ascii_digit() {
                        m += 1;
                    }
                    if m == k + 1 {
                        bare += 1;
                    } else {
                        numbered.push(sql[k + 1..m].parse::<u32>().unwrap());
                    }
                    k = m;
                } else {
                    k += 1;
                }
            }
            assert!(
                numbered.is_empty() || bare == 0,
                "第 {} 行 SQL 混用 ?N 编号与裸 ?，rusqlite 语义不可判",
                line
            );
            let required = if !numbered.is_empty() {
                *numbered.iter().max().unwrap() as usize
            } else {
                bare
            };
            assert_eq!(
                supplied, required,
                "第 {} 行 SQL 需要 {} 个位置参数（最大 ?N/裸 ? 计数），params 实供 {} 个——r246 启动自愈死根的判据原文",
                line,
                required,
                supplied
            );
            checked += 1;
        }
        // 判空自证：解析器若退化成空扫，本文件 17 枚 conn.execute 位（静态 13 + 动态豁免 4）
        // 一枚都不会被审——锁不能这么死，下限只防判据空转
        assert!(checked >= 13, "静态可核位只扫出 {}，少于现状 13——解析器失效", checked);
        assert!(dynamic >= 4, "动态豁免位只扫出 {}，少于现状 4——解析器失效", dynamic);
    }

    /// 行为级锁：启动自愈必须两表同迁（run 置 interrupted + finished_at 落章 +
    /// 空 error_summary 补「可续跑」文案，步骤行同步），且二次调用幂等。
    /// 直接钉死 r246 的「状态分裂」：bind 红时第一条 UPDATE 照提交、第二条永不落——
    /// 只验运行行不动或只验步骤行不动都抓不住这另一半。
    #[test]
    fn startup_self_heal_moves_runs_and_steps_together() {
        let db = test_db();
        // 本库 foreign_keys 开启（首跑红字 ConstraintViolation 实证）：
        // task_runs.task_id 有 FK，run 行必须先有真任务行
        let task = AutomationTask {
            id: "t1".into(),
            name: "启动自愈锁测试任务".into(),
            description: String::new(),
            connection_ids: Vec::new(),
            steps: Vec::new(),
            retry: None,
            notify: false,
            run_on_startup: false,
            enabled: true,
            last_run_at: None,
            last_run_status: None,
            created_at: 1000,
            updated_at: 1000,
            schedule_kind: "off".into(),
            schedule_interval_secs: 0,
            schedule_at_minute: 0,
            reverse_job_id: String::new(),
            next_run_at: None,
        };
        AutomationTaskRepo::insert(&db, &task).unwrap();
        let run = TaskRun {
            id: "r1".into(),
            task_id: "t1".into(),
            trigger_type: "manual".into(),
            connection_id: None,
            status: "running".into(),
            started_at: 1000,
            finished_at: None,
            duration_ms: None,
            error_summary: String::new(),
            checkpoint_json: "{}".into(),
            resumed_from: None,
        };
        TaskRunRepo::insert_run(&db, &run).unwrap();
        let step = TaskRunStep {
            id: "s1".into(),
            run_id: "r1".into(),
            step_index: 0,
            step_id: "st0".into(),
            step_type: "command".into(),
            command_rendered: "echo hi".into(),
            status: "running".into(),
            ..Default::default()
        };
        TaskRunRepo::insert_step(&db, &step).unwrap();

        let n = TaskRunRepo::reset_running_to_interrupted(&db).unwrap();
        assert_eq!(n, 1, "运行行必须被自愈——r246 起这里 bind 必红、返回前就 Err");
        let back = TaskRunRepo::get_run(&db, "r1").unwrap().expect("运行行必须还在");
        assert_eq!(back.status, "interrupted");
        assert!(back.finished_at.unwrap_or(0) > 0, "finished_at 必须盖上章——?1 绑定错了这里就空");
        assert!(!back.error_summary.is_empty(), "空 error_summary 必须补「可续跑」文案，续跑语义有脸可读");
        let steps = TaskRunRepo::get_steps(&db, "r1").unwrap();
        assert_eq!(steps.len(), 1);
        assert_eq!(steps[0].status, "interrupted", "步骤行同步迁——只迁 run 不迁 step 或反之，都是状态分裂");

        // 二次启动幂等：已 interrupted 的行不许被再动、也不许再计数
        assert_eq!(TaskRunRepo::reset_running_to_interrupted(&db).unwrap(), 0);
        assert_eq!(TaskRunRepo::get_run(&db, "r1").unwrap().unwrap().status, "interrupted");
    }
}