use crate::core::error::Result;
use crate::core::types::{Site, SiteBinding, SiteSummary};
use crate::infra::storage::database::Database;

const SITE_COLUMNS: &str = "id, name, domain, local_workdir, connection_id, deploy_config_json, \
     build_config_json, theme_id, theme_config_json, db_type, status, last_deployed_at, created_at, updated_at";

fn row_to_site(row: &rusqlite::Row) -> rusqlite::Result<Site> {
    Ok(Site {
        id: row.get(0)?,
        name: row.get(1)?,
        domain: row.get(2)?,
        local_workdir: row.get(3)?,
        connection_id: row.get(4)?,
        deploy_config_json: row.get(5)?,
        build_config_json: row.get(6)?,
        theme_id: row.get(7)?,
        theme_config_json: row.get(8)?,
        db_type: row.get(9)?,
        status: row.get(10)?,
        last_deployed_at: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

pub struct SiteRepo;

impl SiteRepo {
    pub fn insert(db: &Database, site: &Site) -> Result<()> {
        let conn = db.conn();
        conn.execute(
            "INSERT INTO sites (id, name, domain, local_workdir, connection_id, deploy_config_json, \
             build_config_json, theme_id, theme_config_json, db_type, status, last_deployed_at, created_at, updated_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            rusqlite::params![
                site.id,
                site.name,
                site.domain,
                site.local_workdir,
                site.connection_id,
                site.deploy_config_json,
                site.build_config_json,
                site.theme_id,
                site.theme_config_json,
                site.db_type,
                site.status,
                site.last_deployed_at,
                site.created_at,
                site.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn update(db: &Database, site: &Site) -> Result<usize> {
        let conn = db.conn();
        // last_deployed_at 必须随 update 落库：部署管线成功后经此处写时间戳，
        // 漏列会导致站点卡片「最近部署」永远为空（写库被静默吞掉）。
        let n = conn.execute(
            "UPDATE sites SET name = ?2, domain = ?3, local_workdir = ?4, connection_id = ?5, \
             deploy_config_json = ?6, build_config_json = ?7, theme_id = ?8, theme_config_json = ?9, \
             db_type = ?10, status = ?11, last_deployed_at = ?12, updated_at = ?13 \
             WHERE id = ?1",
            rusqlite::params![
                site.id,
                site.name,
                site.domain,
                site.local_workdir,
                site.connection_id,
                site.deploy_config_json,
                site.build_config_json,
                site.theme_id,
                site.theme_config_json,
                site.db_type,
                site.status,
                site.last_deployed_at,
                site.updated_at,
            ],
        )?;
        Ok(n)
    }

    pub fn get_by_id(db: &Database, id: &str) -> Result<Option<Site>> {
        let conn = db.conn();
        let mut stmt =
            conn.prepare(&format!("SELECT {} FROM sites WHERE id = ?1", SITE_COLUMNS))?;
        let mut rows = stmt.query_map([id], row_to_site)?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    pub fn delete(db: &Database, id: &str) -> Result<usize> {
        let conn = db.conn();
        let n = conn.execute("DELETE FROM sites WHERE id = ?1", [id])?;
        Ok(n)
    }

    pub fn workdir_taken(db: &Database, local_workdir: &str, exclude_id: Option<&str>) -> Result<bool> {
        let conn = db.conn();
        let n: i64 = match exclude_id {
            Some(exclude) => conn.query_row(
                "SELECT COUNT(*) FROM sites WHERE local_workdir = ?1 AND id != ?2",
                rusqlite::params![local_workdir, exclude],
                |r| r.get(0),
            )?,
            None => conn.query_row(
                "SELECT COUNT(*) FROM sites WHERE local_workdir = ?1",
                rusqlite::params![local_workdir],
                |r| r.get(0),
            )?,
        };
        Ok(n > 0)
    }

    /// FR-S2 聚合视图：站点 + 草稿数/已发布数。connection_online 留空（M2 接入探测）。
    pub fn list_summaries(db: &Database) -> Result<Vec<SiteSummary>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT {cols}, \
                (SELECT COUNT(*) FROM contents c WHERE c.site_id = s.id \
                    AND c.deleted_at IS NULL AND c.status = 'draft'), \
                (SELECT COUNT(*) FROM contents c WHERE c.site_id = s.id \
                    AND c.deleted_at IS NULL AND c.status = 'published') \
             FROM sites s ORDER BY s.created_at DESC",
            cols = SITE_COLUMNS
                .split(", ")
                .map(|c| format!("s.{}", c))
                .collect::<Vec<_>>()
                .join(", ")
        ))?;
        let rows = stmt.query_map([], |row| {
            let site = row_to_site(row)?;
            Ok(SiteSummary {
                site,
                draft_count: row.get(14)?,
                published_count: row.get(15)?,
                connection_online: None,
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    // ───────────────── 项目绑定（v19，账本 §6.2） ─────────────────
    // 绑定列不进 SITE_COLUMNS：Site 结构体与 proto/cms.ts 契约保持稳定，
    // 只有绑定命令/面板按需单读单写。

    pub fn get_binding(db: &Database, site_id: &str) -> Result<Option<SiteBinding>> {
        let conn = db.conn();
        let mut stmt = conn.prepare(
            "SELECT id, binding_mode, source_dir, output_dir, write_policy, detected_framework \
             FROM sites WHERE id = ?1",
        )?;
        let mut rows = stmt.query_map([site_id], |row| {
            Ok(SiteBinding {
                site_id: row.get(0)?,
                binding_mode: row.get(1)?,
                source_dir: row.get(2)?,
                output_dir: row.get(3)?,
                write_policy: row.get(4)?,
                detected_framework: row.get(5)?,
            })
        })?;
        match rows.next() {
            Some(row) => Ok(Some(row?)),
            None => Ok(None),
        }
    }

    /// 写入/覆盖绑定列（行必须存在；调用方负责先校验路径与唯一性）。
    pub fn set_binding(db: &Database, binding: &SiteBinding) -> Result<usize> {
        let conn = db.conn();
        let n = conn.execute(
            "UPDATE sites SET binding_mode = ?2, source_dir = ?3, output_dir = ?4, \
             write_policy = ?5, detected_framework = ?6 WHERE id = ?1",
            rusqlite::params![
                binding.site_id,
                binding.binding_mode,
                binding.source_dir,
                binding.output_dir,
                binding.write_policy,
                binding.detected_framework,
            ],
        )?;
        Ok(n)
    }

    /// 解绑：回到 managed 缺省形态。local_workdir 不动（解绑不是删目录）。
    pub fn clear_binding(db: &Database, site_id: &str) -> Result<usize> {
        let conn = db.conn();
        let n = conn.execute(
            "UPDATE sites SET binding_mode = 'managed', source_dir = '', output_dir = '', \
             write_policy = 'manifest_only', detected_framework = '' WHERE id = ?1",
            [site_id],
        )?;
        Ok(n)
    }

    /// 跨模块只读探测：站点是否处于 adopted（供清理/写回侧做保护性判断）。
    pub fn is_adopted(db: &Database, site_id: &str) -> Result<bool> {
        Ok(Self::get_binding(db, site_id)?
            .map(|b| b.binding_mode == "adopted")
            .unwrap_or(false))
    }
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

    fn sample_site(id: &str, workdir: &str) -> Site {
        Site {
            id: id.to_string(),
            name: format!("Site {}", id),
            domain: String::new(),
            local_workdir: workdir.to_string(),
            connection_id: None,
            deploy_config_json: "{}".to_string(),
            build_config_json: "{}".to_string(),
            theme_id: "craft-blog".to_string(),
            theme_config_json: "{}".to_string(),
            db_type: "none".to_string(),
            status: "active".to_string(),
            last_deployed_at: None,
            created_at: 1000,
            updated_at: 1000,
        }
    }

    // 回归：部署管线成功后经 update 写 last_deployed_at，漏列会导致
    // 站点卡片「最近部署」永远为空（UPDATE 曾不含该列，写库被静默吞掉）。
    #[test]
    fn update_persists_last_deployed_at() {
        let db = test_db();
        SiteRepo::insert(&db, &sample_site("site-a", "/tmp/a")).unwrap();

        let mut site = SiteRepo::get_by_id(&db, "site-a").unwrap().unwrap();
        assert_eq!(site.last_deployed_at, None);

        site.last_deployed_at = Some(9999);
        SiteRepo::update(&db, &site).unwrap();

        let reloaded = SiteRepo::get_by_id(&db, "site-a").unwrap().unwrap();
        assert_eq!(reloaded.last_deployed_at, Some(9999));

        let summaries = SiteRepo::list_summaries(&db).unwrap();
        assert_eq!(summaries[0].site.last_deployed_at, Some(9999));
    }

    #[test]
    fn insert_then_summary_counts_contents() {        let db = test_db();
        SiteRepo::insert(&db, &sample_site("site-a", "/tmp/a")).unwrap();
        let summaries = SiteRepo::list_summaries(&db).unwrap();
        assert_eq!(summaries.len(), 1);
        assert_eq!(summaries[0].draft_count, 0);

        // 注意：作用域结束必须释放 db 锁，否则下面 list_summaries 同线程二次加锁会死锁
        {
            let conn = db.conn();
            conn.execute(
                "INSERT INTO contents (id, site_id, type, title, slug, status, created_at, updated_at) \
                 VALUES ('c1', 'site-a', 'post', 'Hello', 'hello', 'draft', 1, 1)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO contents (id, site_id, type, title, slug, status, published_at, created_at, updated_at) \
                 VALUES ('c2', 'site-a', 'post', 'World', 'world', 'published', 5, 1, 1)",
                [],
            )
            .unwrap();
            // 回收站内容不计入统计
            conn.execute(
                "INSERT INTO contents (id, site_id, type, title, slug, status, deleted_at, created_at, updated_at) \
                 VALUES ('c3', 'site-a', 'post', 'Gone', 'gone', 'draft', 9, 1, 1)",
                [],
            )
            .unwrap();
        }
        let summaries = SiteRepo::list_summaries(&db).unwrap();
        assert_eq!(summaries[0].draft_count, 1);
        assert_eq!(summaries[0].published_count, 1);
    }

    #[test]
    fn binding_roundtrip_and_defaults() {
        let db = test_db();
        SiteRepo::insert(&db, &sample_site("site-a", "/tmp/a")).unwrap();

        // v19 迁移默认值：老行自动是 managed / manifest_only / 空目录
        let default_binding = SiteRepo::get_binding(&db, "site-a").unwrap().unwrap();
        assert_eq!(default_binding.binding_mode, "managed");
        assert_eq!(default_binding.write_policy, "manifest_only");
        assert_eq!(default_binding.source_dir, "");
        assert!(!SiteRepo::is_adopted(&db, "site-a").unwrap());

        // 覆盖写：adopted 接管
        let binding = SiteBinding {
            site_id: "site-a".to_string(),
            binding_mode: "adopted".to_string(),
            source_dir: "/projects/my-vue-app".to_string(),
            output_dir: "/projects/my-vue-app".to_string(),
            write_policy: "manifest_only".to_string(),
            detected_framework: "vue".to_string(),
        };
        assert_eq!(SiteRepo::set_binding(&db, &binding).unwrap(), 1);
        let got = SiteRepo::get_binding(&db, "site-a").unwrap().unwrap();
        assert_eq!(got.binding_mode, "adopted");
        assert_eq!(got.source_dir, "/projects/my-vue-app");
        assert_eq!(got.detected_framework, "vue");
        assert!(SiteRepo::is_adopted(&db, "site-a").unwrap());

        // 解绑回 managed 缺省（local_workdir 不受影响）
        assert_eq!(SiteRepo::clear_binding(&db, "site-a").unwrap(), 1);
        let after = SiteRepo::get_binding(&db, "site-a").unwrap().unwrap();
        assert_eq!(after.binding_mode, "managed");
        assert_eq!(after.source_dir, "");
        assert_eq!(SiteRepo::get_by_id(&db, "site-a").unwrap().unwrap().local_workdir, "/tmp/a");

        // 不存在的站点：get 返回 None，set 影响 0 行
        assert!(SiteRepo::get_binding(&db, "ghost").unwrap().is_none());
        let ghost = SiteBinding { site_id: "ghost".into(), binding_mode: "adopted".into(), source_dir: String::new(), output_dir: String::new(), write_policy: "manifest_only".into(), detected_framework: String::new() };
        assert_eq!(SiteRepo::set_binding(&db, &ghost).unwrap(), 0);
    }

    #[test]
    fn workdir_uniqueness_check() {
        let db = test_db();
        SiteRepo::insert(&db, &sample_site("site-a", "/tmp/a")).unwrap();
        assert!(SiteRepo::workdir_taken(&db, "/tmp/a", None).unwrap());
        assert!(!SiteRepo::workdir_taken(&db, "/tmp/a", Some("site-a")).unwrap());
        assert!(!SiteRepo::workdir_taken(&db, "/tmp/b", None).unwrap());
    }
}
