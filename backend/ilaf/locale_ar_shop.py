"""Arabic wording of the shop mails: saved basket reminder, the thank-you after delivery, loyalty points and the unsubscribe note."""

TEXTS = {
    "You get this because of an order or a basket you saved. Unsubscribe in one click: {url}":
        "وصلتك هذه الرسالة بسبب طلب أو سلة حفظتها. يمكنك إلغاء الاشتراك بنقرة واحدة: {url}",
    "You left something in your basket at {shop}": "تركت منتجات في سلتك لدى {shop}",
    "Your basket is waiting": "سلتك بانتظارك",
    "You saved a basket at {shop}. Your items are still there.": "حفظت سلة لدى {shop}. منتجاتك ما زالت موجودة.",
    "Go back to my basket": "العودة إلى سلتي",
    "Thank you for your order from {shop}. We hope you enjoy it.": "شكراً لطلبك من {shop}. نتمنى أن ينال إعجابك.",
    "A thank-you gift for your next order: use the code {code}.": "هدية شكر لطلبك القادم: استخدم الرمز {code}.",
    "How was your order from {shop}?": "كيف كان طلبك من {shop}؟",
    "Thank you": "شكراً لك",
    "You earned {points} points. Your balance is {balance} points.": "ربحت {points} نقطة. رصيدك الآن {balance} نقطة.",
}

ERRORS = {
    "Points cannot be used together with a discount code.": "لا يمكن استخدام النقاط مع رمز خصم في الطلب نفسه.",
    "Points cannot be used on this shop.": "لا يمكن استخدام النقاط في هذا المتجر.",
    "You do not have enough points yet.": "ليس لديك نقاط كافية بعد.",
    "Enter a whole number of points, plus or minus.": "أدخل عدداً صحيحاً من النقاط، موجباً أو سالباً.",
    "Write the reason.": "اكتب السبب.",
    "The balance cannot go below zero.": "لا يمكن أن ينزل الرصيد عن صفر.",
    "Enter how many points each 1 spent earns.": "أدخل عدد النقاط التي يكسبها كل 1 يُنفق.",
    "Enter how much one reward takes off.": "أدخل قيمة الخصم الذي تمنحه مكافأة واحدة.",
    "Enter how many points one reward costs.": "أدخل عدد النقاط التي تكلّفها مكافأة واحدة.",
    "Keep it to 300 characters.": "اكتفِ بـ 300 حرف.",
    "Use plain text.": "استخدم نصاً عادياً.",
    "Choose one of your discount codes.": "اختر أحد رموز الخصم لديك.",
    "Write a label of up to 24 characters.": "اكتب وسماً لا يزيد عن 24 حرفاً.",
    "A customer can have up to 10 labels.": "يمكن أن يحمل العميل ما يصل إلى 10 أوسمة.",
    "Write a subject of up to 120 characters.": "اكتب عنواناً لا يزيد عن 120 حرفاً.",
    "Write a message of up to 1000 characters.": "اكتب رسالة لا تزيد عن 1000 حرف.",
    "Choose a label.": "اختر وسماً.",
    "A message can go to up to 500 customers. Choose a label to send to fewer.": "يمكن إرسال الرسالة إلى 500 عميل كحد أقصى. اختر وسماً لتصل إلى عدد أقل.",
    "You already sent a message to your customers in the last 24 hours. Try again tomorrow.": "أرسلت رسالة إلى عملائك خلال آخر 24 ساعة. حاول مجدداً غداً.",
    "Nobody with an e-mail address and a yes to offers matches.": "لا يوجد عملاء لديهم بريد إلكتروني ووافقوا على العروض.",
    "Give the reply a short name (up to 40 characters).": "أعطِ الرد اسماً قصيراً (حتى 40 حرفاً).",
    "Write the message (up to 600 characters).": "اكتب الرسالة (حتى 600 حرف).",
    "You can save up to 20 quick replies.": "يمكنك حفظ ما يصل إلى 20 رداً سريعاً.",
}

# Digital products, free downloads and memberships (kept in their own file).
from .locale_ar_digital import ERRORS as _DIGITAL_ERRORS, TEXTS as _DIGITAL_TEXTS  # noqa: E402

TEXTS.update(_DIGITAL_TEXTS)
ERRORS.update(_DIGITAL_ERRORS)
