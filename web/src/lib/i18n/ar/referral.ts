import type { Messages } from "../messages";
import type { referral as en } from "../en/referral";

// Arabic texts of the referral programme.
export const referral: Messages<typeof en> = {
  "referral.nav": "الدعوات",
  "referral.bar": "دعوة",
  "referral.keywords": "دعوة أصدقاء شهر مجاني رمز الإحالة رابط مشاركة مكافأة",
  "referral.title": "ادعُ صديقًا واحصل على شهر مجاني",
  "referral.sub": "عندما يشترك من دعوته في باقة مدفوعة، نضيف شهرًا مجانيًا إلى باقتك.",
  "referral.linkLabel": "رابط دعوتك",
  "referral.copy": "نسخ الرابط",
  "referral.copied": "تم نسخ الرابط",
  "referral.copyFailed": "تعذّر النسخ. حدّد الرابط وانسخه يدويًا.",
  "referral.whatsapp": "مشاركة عبر واتساب",
  "referral.shareText": "أستخدم BENCH لبطاقة أعمالي الرقمية. انضم عبر رابطي: {link}",
  "referral.signedUp": "سجّلوا",
  "referral.subscribed": "اشتركوا في باقة",
  "referral.rewarded": "المكافآت الممنوحة",
  "referral.monthsEarned": "الأشهر المجانية المكتسبة",
  "referral.waiting": "{count} شهر مجاني بانتظار أول باقة لك",
  "referral.rulesTitle": "كيف يعمل",
  "referral.rules": "شارك رابطك. عندما يسجّل شخص عبره ويدفع أول دفعة لباقة مدفوعة، تحصل على 30 يومًا مجانية في باقتك. يمكنك كسب حتى 12 شهرًا مجانيًا في السنة. لا تُحتسب الفترات التجريبية ولا الباقات الممنوحة يدويًا.",
  "referral.peopleTitle": "من دعوتهم",
  "referral.none": "لم يسجّل أحد عبر رابطك بعد.",
  "referral.status.signed_up": "سجّل",
  "referral.status.subscribed": "دفع",
  "referral.status.rewarded": "مُنح شهر مجاني",
  "referral.status.waiting": "شهر مجاني بالانتظار",
};
