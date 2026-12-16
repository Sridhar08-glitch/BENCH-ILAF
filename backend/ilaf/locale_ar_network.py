"""Arabic texts of the people network (Discover, connections, chat, moderation): error messages, validation messages and e-mail sentences.

Merged into the main Arabic catalogue by `locale_ar.py`."""

TEXTS = {
    # errors
    "This is not possible right now.": "هذا غير ممكن الآن.",
    "You cannot use the network right now.": "لا يمكنك استخدام الشبكة الآن.",
    "You have sent many requests today. Please try again tomorrow.": "أرسلت طلبات كثيرة اليوم. يُرجى المحاولة غدًا.",
    "You are sending messages too fast. Please wait a moment.": "ترسل الرسائل بسرعة كبيرة. يُرجى الانتظار قليلًا.",
    "You just sent this message.": "لقد أرسلت هذه الرسالة للتو.",
    "You have sent many reports today. Please try again tomorrow.": "أرسلت بلاغات كثيرة اليوم. يُرجى المحاولة غدًا.",
    # validation
    "You cannot do this to yourself.": "لا يمكنك فعل هذا مع نفسك.",
    "Choose an industry from the list.": "اختر مجالًا من القائمة.",
    "The city can have up to 60 characters.": "يمكن أن تتكون المدينة من 60 حرفًا كحد أقصى.",
    "The headline can have up to 120 characters.": "يمكن أن يتكون العنوان التعريفي من 120 حرفًا كحد أقصى.",
    "Use plain text, without the signs < and >.": "استخدم نصًا عاديًا دون العلامتين < و >.",
    "Add up to 5 tags.": "أضف 5 وسوم كحد أقصى.",
    "A tag can have up to 24 letters, numbers or dashes.": "يمكن أن يتكون الوسم من 24 حرفًا أو رقمًا أو شرطة كحد أقصى.",
    "The note can have up to 300 characters.": "يمكن أن تتكون الملاحظة من 300 حرف كحد أقصى.",
    "The note can have up to 500 characters.": "يمكن أن تتكون الملاحظة من 500 حرف كحد أقصى.",
    "You cannot connect with yourself.": "لا يمكنك التواصل مع نفسك.",
    "Choose one of your published cards.": "اختر إحدى بطاقاتك المنشورة.",
    "Write a message first.": "اكتب رسالة أولًا.",
    "A message can have up to 2000 characters.": "يمكن أن تتكون الرسالة من 2000 حرف كحد أقصى.",
    "A message can have up to 3 links.": "يمكن أن تحتوي الرسالة على 3 روابط كحد أقصى.",
    "Choose what you are reporting.": "اختر ما تبلّغ عنه.",
    "Choose a reason from the list.": "اختر سببًا من القائمة.",
    "Choose accepted, pending_in or pending_out.": "اختر accepted أو pending_in أو pending_out.",
    "Choose who may write to you.": "اختر من يمكنه مراسلتك.",
    "Choose who may send you requests.": "اختر من يمكنه إرسال طلبات إليك.",
    "Send the id of the last message you read.": "أرسل معرّف آخر رسالة قرأتها.",
    "Choose hide_listing, ban_user or none.": "اختر hide_listing أو ban_user أو none.",
    "This report has no listed card to hide.": "لا توجد في هذا البلاغ بطاقة مدرجة لإخفائها.",
    "This report has no person to ban.": "لا يوجد في هذا البلاغ شخص لحظره.",
    "Choose ok or hidden.": "اختر ok أو hidden.",
    # e-mail
    "{name} wants to connect with you": "{name} يريد التواصل معك",
    "A new connection request": "طلب تواصل جديد",
    "{name} sent you a connection request.": "أرسل لك {name} طلب تواصل.",
    "Open your requests": "افتح طلباتك",
    # staff activity log
    "Banned a person from the network": "حظر شخصًا من الشبكة",
    "Handled a network report": "عالج بلاغًا في الشبكة",
    "Hid a card from Discover in the network": "أخفى بطاقة من الاستكشاف في الشبكة",
    "Let a banned person back into the network": "أعاد شخصًا محظورًا إلى الشبكة",
    "Let a hidden card show in Discover again": "أعاد إظهار بطاقة مخفية في الاستكشاف",
}

PATTERNS = []
