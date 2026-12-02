import { registerText } from "./text";
import { registerImage } from "./image";
import { registerShape } from "./shape";
import { registerMetric } from "./metric";
import { registerProgress } from "./progress";
import { registerSkeleton } from "./skeleton";
import { registerSpin } from "./spin";
import { registerEmptyState } from "./emptyState";
import { registerVideo } from "./video";
import { registerAudio } from "./audio";
import { registerAvatar } from "./avatar";
import { registerBacktop } from "./backtop";
import { registerTag } from "./tag";
import { registerSwitch } from "./switch";
import { registerBadge } from "./badge";
import { registerLinkButton } from "./linkButton";
import { registerHeroBand } from "./heroBand";
import { registerSectionBand } from "./sectionBand";
import { registerFeatureCards } from "./featureCards";
import { registerSiteFooter } from "./siteFooter";
import { registerStatBand } from "./statBand";
import { registerLogoMarquee } from "./logoMarquee";
import { registerTestimonialWall } from "./testimonialWall";
import { registerArticleListCard } from "./articleListCard";
import { registerGalleryGrid } from "./galleryGrid";
import { registerCheckList } from "./checkList";
import { registerFloatButton } from "./floatButton";

/**
 * 注册基础组件（网站编辑器）
 * - 文本、图片、形状、指标、进度、加载占位、空状态、音视频、头像、返回顶部、标签、开关、徽标
 */
export function registerBasicComponents(): void {
  registerText();
  registerImage();
  registerShape();
  registerMetric();
  registerProgress();
  registerSkeleton();
  registerSpin();
  registerEmptyState();
  registerVideo();
  registerAudio();
  registerAvatar();
  registerBacktop();
  registerTag();
  registerSwitch();
  registerBadge();
  // 刀 107：链接按钮 —— 内容站桥接第一词（链接契约照 image 先例，渐变词汇照 text 先例）
  registerLinkButton();
  // 刀 B（r224）：主视觉段 + 通栏版式段 —— 内容站桥接第二对（配套件共用 sectionBandShared 版式裁决）
  registerHeroBand();
  registerSectionBand();
  // 刀 C（r225）：内容卡网格 —— 内容站桥接第四词（items 数据网格 + 整卡可点，共用 featureCardsShared 裁决）
  registerFeatureCards();
  // 刀 E（r229）：站点页脚 —— 内容站桥接第五词（group 扁平分栏链接 + 品牌/版权，共用 siteFooterShared 裁决）
  registerSiteFooter();
  // 刀 F（r230）：数据统计带 —— 内容站桥接第六词（通栏色带 + 数字阵列，版式复用 resolveBandLook，链接/渐变/hover/countUp 零携带）
  registerStatBand();
  // 刀 G（r231）：品牌跑马灯 —— 内容站桥接第七词（logo 无缝循环带；词表首枚动画件，codegen 必出 @keyframes，渐变/BAND_CTA_HOVERS 零携带）
  registerLogoMarquee();
  // 刀 H（r232）：客户证言墙 —— 内容站桥接第八词（引文+署名阵列；版式复用 resolveBandLook，链接/渐变/hover/星级/列键零携带）
  registerTestimonialWall();
  // 刀 I（r233）：文章列表卡 —— 内容站桥接第九词（标题/摘要/日期/标签文章卡阵列，整卡可点；版式复用 featureCardsShared 同一把尺，list 专席双件并存并词）
  registerArticleListCard();
  // 刀 J（r234）：图片画廊网格 —— 内容站桥接第十词（图格阵列 + 可选题注 + 可选整格入口；版式复用 resolveBandLook，gallery 专席并词置首；灯箱=运行时交互走 event_bind 修复通道，非本件字段）
  registerGalleryGrid();
  // 刀 K（r235）：特性清单 —— 内容站桥接第十一词（单文字槽条目阵列，前置字形=text 组成部分原文直出；版式复用 resolveBandLook（band 族第九次复用），icon/done/链接/列键零携带；参考站 .feature-list 真形承接位）
  registerCheckList();
  // 刀 L（r236）：悬浮按钮 —— 原子层 A1 首例（营销站悬浮咨询/客服小钮；钮面复用 resolveLinkButtonLook、面形照 backtop、缩放复用 backtopScale；link 契约七方同名，fixed/sticky/行为 JS/icon/badge 零携带，三处同构）
  registerFloatButton();
}
