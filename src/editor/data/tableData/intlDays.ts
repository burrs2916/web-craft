/**
 * 国际重点日期标注（含中/英双语文案）—— 日历格子上的「节日/纪念日」提示，口径唯一在编辑区。
 *
 * 只收录国际通行节日（international / Western observances）：固定月日 + 「第 N 个星期几」
 * + 复活节系移动节日。任何地区性 / 单一文化的节日**不进这张表**（需要时走 `cellOverrides`
 * 每格自定义）。标题栏 / 星期栏 / 按钮文案走 `calendarLocale.ts`，本文件只管**节日名**。
 *
 * 发布端靠 `toString()` 内联同一份源码，**必须完全自包含**
 * （不引用任何模块作用域标识符、无模板字符串、无 `</script>` 字面量）。
 * 第二参 locale 缺省走中文 —— 老配置不传就是中文，零回归。
 * return null = 这一天没有国际节日。
 */

/** dateKey: YYYY-MM-DD → { name, kind }；非法/无节日返回 null */
export function internationalDayInfo(dateKey: string, locale?: string): { name: string; kind: string } | null {
  if (typeof dateKey !== "string") return null;
  const parts = dateKey.trim().split("-");
  if (parts.length < 3) return null;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;

  var en = String(locale === null || locale === undefined ? "" : locale).trim().toLowerCase() === "en";

  // 固定月日
  var F_ZH: { [k: string]: string } = {
    "1-1": "元旦",
    "2-14": "情人节",
    "4-1": "愚人节",
    "5-1": "国际劳动节",
    "10-31": "万圣夜",
    "11-11": "英联邦荣军日",
    "12-24": "平安夜",
    "12-25": "圣诞节",
    "12-26": "节礼日",
    "12-31": "跨年夜",
  };
  var F_EN: { [k: string]: string } = {
    "1-1": "New Year's Day",
    "2-14": "Valentine's Day",
    "4-1": "April Fools' Day",
    "5-1": "International Workers' Day",
    "10-31": "Halloween",
    "11-11": "Remembrance Day",
    "12-24": "Christmas Eve",
    "12-25": "Christmas",
    "12-26": "Boxing Day",
    "12-31": "New Year's Eve",
  };
  var F = en ? F_EN : F_ZH;
  var fixed = F[m + "-" + d];
  if (fixed) return { name: fixed, kind: "fixed" };

  // 第 N 个星期几（0=周日）
  const dow = new Date(y, m - 1, d).getDay();

  if (m === 5 && dow === 0) {
    // 5 月第 2 个周日：母亲节
    if (Math.ceil(d / 7) === 2) return en ? { name: "Mother's Day", kind: "weekday" } : { name: "母亲节", kind: "weekday" };
  }
  if (m === 6 && dow === 0) {
    // 6 月第 3 个周日：父亲节
    if (Math.ceil(d / 7) === 3) return en ? { name: "Father's Day", kind: "weekday" } : { name: "父亲节", kind: "weekday" };
  }
  if (m === 11 && dow === 4) {
    // 11 月第 4 个周四：感恩节（美国）
    if (Math.ceil(d / 7) === 4) return en ? { name: "Thanksgiving", kind: "weekday" } : { name: "感恩节", kind: "weekday" };
  }
  if (m === 10 && dow === 3) {
    // 10 月第 2 个周三：感恩节（加拿大）
    if (Math.ceil(d / 7) === 2) return en ? { name: "Thanksgiving (Canada)", kind: "weekday" } : { name: "加拿大感恩节", kind: "weekday" };
  }

  // 复活节（春分后第一个周日）与相关移动节日
  function easter(yy: number): { month: number; day: number } {
    var a = yy % 19;
    var b = Math.floor(yy / 100);
    var c = yy % 100;
    var dd = Math.floor(b / 4);
    var e = b % 4;
    var f = Math.floor((b + 8) / 25);
    var g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - dd - g + 15) % 30;
    var i = Math.floor(c / 4);
    var k = c % 4;
    var l = (32 + 2 * e + 2 * i - h - k) % 7;
    var mm = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * mm + 114) / 31);
    var day = ((h + l - 7 * mm + 114) % 31) + 1;
    return { month: month, day: day };
  }

  try {
    const easterDate = easter(y);
    if (m === easterDate.month && d === easterDate.day) {
      return en ? { name: "Easter Sunday", kind: "easter" } : { name: "复活节", kind: "easter" };
    }
    // 复活节前 46 天：圣灰日
    const es = Date.UTC(y, easterDate.month - 1, easterDate.day);
    const ash = new Date(es - 46 * 86400000);
    if (ash.getUTCMonth() + 1 === m && ash.getUTCDate() === d) {
      return en ? { name: "Ash Wednesday", kind: "easter" } : { name: "圣灰日", kind: "easter" };
    }
    // 复活节后 39 天：耶稣升天节
    const asc = new Date(es + 39 * 86400000);
    if (asc.getUTCMonth() + 1 === m && asc.getUTCDate() === d) {
      return en ? { name: "Ascension Day", kind: "easter" } : { name: "耶稣升天节", kind: "easter" };
    }
    // 复活节后 49 天：圣灵降临节
    const pent = new Date(es + 49 * 86400000);
    if (pent.getUTCMonth() + 1 === m && pent.getUTCDate() === d) {
      return en ? { name: "Pentecost Sunday", kind: "easter" } : { name: "圣灵降临节", kind: "easter" };
    }
  } catch {
    return null;
  }

  return null;
}
