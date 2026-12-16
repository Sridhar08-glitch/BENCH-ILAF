"""More ways people ask. Extra keywords for topics defined in the other files: everyday wording, dialect, short forms.
EXTRA maps a topic id to {"en": [...], "ar": [...]}; kb/__init__ adds them to the topic."""

EXTRA = {
    "start_personal": {
        "en": ["best way to start", "how do i begin using", "how to use the app", "show me around", "what should i do first", "where do i start"],
        "ar": ["اول شي اسويه", "من وين ابدا", "طريقه الاستخدام", "ارشدني", "ماذا افعل اولا"]},
    "start_company": {
        "en": ["whole team cards", "cards for my team", "cards for all employees", "cards for staff", "business with employees", "team of employees", "cards for my company"],
        "ar": ["بطاقات لكل الفريق", "بطاقات للموظفين", "بطاقات لشركتي", "بطاقات لكل موظفي الشركه", "فريقي كله"]},
    "start_employee": {
        "en": ["manager sent me invite", "boss sent invite", "invite from my employer", "got an invite", "join using invite link", "accept the invite", "my manager sent me an invite link"],
        "ar": ["مديري ارسل لي دعوه", "ارسل لي مديري رابط", "وصلني رابط دعوه", "دعوه من صاحب العمل", "قبلت الدعوه"]},
    "buttons_add": {
        "en": ["put my phone number", "add phone number", "add my number", "put my email", "contact details on card", "add youtube", "add website link", "social accounts", "put instagram", "add my phone"],
        "ar": ["احط رقمي", "ضع رقم هاتفي", "اضيف رقمي", "حط الانستقرام", "حسابات التواصل", "اضع رقم الجوال", "ضع واتساب"]},
    "edit_card": {
        "en": ["change email address on card", "change my email on the card", "update my phone", "change company on my card", "change my position", "change my details", "fix a typo on my card", "edit my information"],
        "ar": ["غير ايميلي في البطاقه", "غير بريدي في البطاقه", "تعديل بياناتي", "غير منصبي", "صحح خطا في بطاقتي"]},
    "publish_card": {
        "en": ["make my card visible", "make card public", "visible to everyone", "make it visible", "make my card available", "launch my card", "activate my card"],
        "ar": ["اجعل بطاقتي ظاهره", "اجعلها عامه", "تفعيل بطاقتي", "اطلق بطاقتي", "ظاهره للجميع"]},
    "card_address": {
        "en": ["change the end of my url", "custom url for card", "pick my own address", "short url", "change card url", "end of my link", "choose my link name"],
        "ar": ["غير اخر الرابط", "اختار رابط خاص", "رابط مختصر", "رابط باسمي"]},
    "delete_card": {
        "en": ["delete a card i do not need", "get rid of a card", "remove a card i dont need", "i do not need this card anymore", "delete unused card"],
        "ar": ["احذف بطاقه ما احتاجها", "ازل بطاقه", "تخلص من بطاقه", "لم اعد احتاج هذه البطاقه"]},
    "colours_fonts": {
        "en": ["different font", "font for arabic text", "arabic text font", "change typeface", "colours of the card", "brand colours on card", "pick another colour", "font size", "choose a font for arabic"],
        "ar": ["اغير لون البطاقه", "ابغى اغير لون", "غير لون البطاقه", "خط مختلف", "خط للنص العربي", "اختيار خط", "لون اخر"]},
    "animation": {
        "en": ["cool effect", "intro effect", "card opens with effect", "animation when card opens", "open with a nice effect", "opening effect for my card"],
        "ar": ["تاثير عند الفتح", "حركه جميله", "بطاقتي تفتح بتاثير", "حركه عند الفتح"]},
    "section_video": {
        "en": ["clip", "add a clip", "company video", "youtube clip", "upload mp4", "intro clip", "put a clip", "film on my card", "add a movie"],
        "ar": ["مقطع", "اضافه مقطع", "فيديو الشركه", "رفع مقطع", "اضع فيديو"]},
    "section_products": {
        "en": ["restaurant menu with prices", "menu with prices", "sell things", "show my products", "product list", "price list on card", "i run a restaurant", "sell online"],
        "ar": ["قائمه الطعام بالاسعار", "ابيع منتجاتي", "اعرض منتجاتي", "قائمه المنتجات", "عندي مطعم", "ابيع اونلاين"]},
    "section_gallery": {
        "en": ["pictures of my projects", "show pictures of my projects", "portfolio", "photos of projects", "images of my work", "show my work pictures", "project photos"],
        "ar": ["صور مشاريعي", "عرض اعمالي بالصور", "معرض اعمال", "صور من اعمالي"]},
    "section_hours": {
        "en": ["what time we open", "show opening time", "working time", "opening time on the card", "show when we are open", "our opening times", "when are you open"],
        "ar": ["متى نفتح", "اعرض وقت الدوام", "وقت الفتح على البطاقه", "اضف مواعيد الدوام"]},
    "section_map": {
        "en": ["shop address with directions", "show my address with a map", "location pin", "add location", "get directions", "navigate to us", "directions to my shop", "my shop location"],
        "ar": ["عنوان المحل مع اتجاهات", "اظهر عنواني على خريطه", "اضف موقع", "الاتجاهات الى محلي", "موقع محلي"]},
    "section_booking": {
        "en": ["schedule a call", "clients schedule call", "clients book me", "customers book appointments", "online booking", "let clients book a call", "clients should be able to schedule"],
        "ar": ["عملائي يحجزون موعد", "جدوله مكالمه", "حجز اونلاين", "العملاء يحجزون", "اجعل العملاء يحجزون مكالمه"]},
    "share_link": {
        "en": ["send my link on whatsapp", "link i can send", "send my card link", "copy my card link", "card url", "url of my card", "link to send to people"],
        "ar": ["ارسل رابطي على واتساب", "رابط ارسله", "انسخ رابط بطاقتي", "رابط بطاقتي للارسال"]},
    "share_qr": {
        "en": ["print qr on flyer", "qr on flyer", "qr for printing", "qr on poster", "qr size for print", "print the qr code", "qr on my business card", "print qr"],
        "ar": ["اطبع الباركود", "طباعه الباركود", "رمز على منشور", "رمز للطباعه", "الباركود على الكرت"]},
    "share_nfc": {
        "en": ["program nfc sticker", "nfc stickers", "nfc chip", "nfc tags", "tap sticker", "i bought nfc stickers", "program nfc tag"],
        "ar": ["برمجه ملصق nfc", "ملصقات nfc", "شريحه nfc", "اشتريت ملصقات nfc"]},
    "wallet_pass": {
        "en": ["card in iphone wallet", "iphone wallet", "add to my wallet", "wallet on phone", "my card in my wallet"],
        "ar": ["بطاقتي في محفظه الايفون", "محفظه الايفون", "ضع بطاقتي في المحفظه"]},
    "email_signature": {
        "en": ["card under my emails", "card in email footer", "put card in email", "email footer", "signature under my emails", "email signature with qr", "put my card under my emails"],
        "ar": ["بطاقتي اسفل رسائلي", "في ذيل الايميل", "ضع بطاقتي في الايميل", "توقيع تحت رسائلي"]},
    "event_mode": {
        "en": ["exhibiting", "exhibition next week", "tool for meeting people", "meeting people at events", "trade show tool", "networking tool", "conference tool", "i am exhibiting"],
        "ar": ["عندي معرض", "اداه للقاء الناس", "اداه للمؤتمرات", "اقابل الناس في الفعاليات", "اشارك في معرض"]},
    "save_contact": {
        "en": ["customers download my number", "download my phone number", "save my number on their phone", "customers save me to contacts", "add me to their phone", "how customers save my number"],
        "ar": ["العملاء يحفظون رقمي", "تنزيل رقمي", "يضيفوني لجوالهم", "كيف يحفظ العميل رقمي"]},
    "contacts_manage": {
        "en": ["customer filled the form", "read form answers", "where do form submissions go", "see submissions", "lead details", "who filled my form", "where do leads go", "a customer filled the form"],
        "ar": ["عميل عبى النموذج", "اين تذهب النماذج", "اقرا ردود النموذج", "تفاصيل العميل", "من عبى النموذج"]},
    "contacts_export": {
        "en": ["leads in a spreadsheet", "all leads spreadsheet", "export everything to excel", "leads to excel", "spreadsheet of leads", "get all leads in a spreadsheet"],
        "ar": ["العملاء في ملف اكسل", "كل العملاء في جدول", "صدر كل شيء الى اكسل"]},
    "scan_paper_card": {
        "en": ["stack of paper cards", "paper business cards to add", "digitize business cards", "business cards into my phone", "add paper cards", "capture business card", "paper cards i collected"],
        "ar": ["كومه بطاقات ورقيه", "بطاقات ورقيه اضيفها", "رقمنه بطاقات الاعمال", "بطاقات جمعتها"]},
    "contacts_visibility": {
        "en": ["colleagues see my leads", "coworkers see leads", "can others see my leads", "who can access my leads", "shared leads", "team see leads", "can colleagues see the leads from my card"],
        "ar": ["زملائي يرون عملائي", "هل يرى الاخرون عملائي", "من يصل الى عملائي", "العملاء المشتركين"]},
    "orders_manage": {
        "en": ["customer ordered", "where do i see the order", "new order", "find orders", "order from my card", "a customer ordered something"],
        "ar": ["عميل طلب", "اين اشوف الطلب", "طلب جديد", "طلب من بطاقتي"]},
    "analytics_overview": {
        "en": ["how many people looked", "people looked at my card", "card views this week", "views this week", "visits to my card", "traffic", "viewed my card", "how many looked at my card"],
        "ar": ["كم شخص شاف بطاقتي", "مشاهدات هذا الاسبوع", "زيارات بطاقتي", "عدد من شاهدوا بطاقتي"]},
    "analytics_sources": {
        "en": ["scan the qr or tap nfc", "qr or nfc which", "more scans or taps", "where traffic comes from", "compare qr and nfc", "did more people scan or tap"],
        "ar": ["مسح الرمز او لمس nfc", "قارن بين qr وnfc", "من اين تاتي الزيارات"]},
    "analytics_heatmap": {
        "en": ["hours with most traffic", "most traffic hours", "peak time", "best time of day", "busiest hours", "which hours get the most traffic"],
        "ar": ["اكثر الساعات زيارات", "وقت الذروه", "افضل وقت في اليوم", "اي ساعات فيها زيارات اكثر"]},
    "invite_people": {
        "en": ["add five employees", "add new employees", "add several employees", "add a new employee", "onboard staff", "bring my staff in", "add five new employees", "add employees"],
        "ar": ["ازاي اضيف موظف", "اضيف موظف جديد للشركه", "اضافه موظفين جدد", "ضم موظفين", "اضيف خمسه موظفين"]},
    "roles_explained": {
        "en": ["admin can do vs employee", "what can admin do", "admin vs employee", "admin permissions", "difference between roles", "what can an admin do that an employee cannot"],
        "ar": ["الفرق بين المالك والمسؤول", "الفرق بين المسؤول والموظف", "صلاحيات المسؤول", "ماذا يفعل المسؤول", "وش الفرق بين المالك والمسؤول"]},
    "remove_person": {
        "en": ["resigned", "take off the team", "take her off", "employee resigned", "remove a person from team", "terminated employee", "staff left", "take him off the team", "resigned take her off the team"],
        "ar": ["استقال", "شيله من الفريق", "ازل من الفريق", "موظف استقال", "ازاله شخص من الفريق"]},
    "reassign_card": {
        "en": ["move card between employees", "move a card from one employee to another", "card to another employee", "change card holder", "give card to another employee"],
        "ar": ["انقل البطاقه من موظف لاخر", "بطاقه لموظف اخر", "تغيير حامل البطاقه"]},
    "departments": {
        "en": ["sales department", "department with its own look", "own design for a team", "separate designs for teams", "i need a department", "department of sales"],
        "ar": ["قسم المبيعات", "اضيف قسم للمبيعات", "تصميم خاص لقسم", "اريد قسم"]},
    "field_rules": {
        "en": ["control employee edits", "employees keep changing titles", "control what staff can edit", "lock titles", "employees changing their titles", "i want to control what employees edit"],
        "ar": ["تحكم بتعديلات الموظفين", "الموظفون يغيرون مسمياتهم", "اتحكم بما يعدله الموظفون", "اقفل المسميات"]},
    "approvals_manage": {
        "en": ["approve staff changes", "review employee changes", "staff change requests", "approve the changes my staff asked for", "changes my staff asked for"],
        "ar": ["وافق على تعديلات الموظفين", "راجع تعديلات الموظفين", "طلبات تعديل الموظفين"]},
    "brand_look": {
        "en": ["logo and colours", "where do i put the logo", "put company logo", "company colours", "brand logo", "where do i put the company logo and colours"],
        "ar": ["الشعار والالوان", "اين اضع الشعار", "ضع شعار الشركه", "الوان الشركه"]},
    "custom_domain": {
        "en": ["cards on my domain", "cards live on my domain", "subdomain for cards", "use our own website address", "our domain", "cards on our own address"],
        "ar": ["بطاقات على نطاقي", "نطاق فرعي للبطاقات", "استخدم عنوان موقعنا", "نطاقنا"]},
    "domain_problem": {
        "en": ["dns check failing", "dns keeps failing", "domain check failing", "verification keeps failing", "the dns check keeps failing"],
        "ar": ["فحص dns يفشل", "تحقق النطاق يفشل", "dns ما يشتغل"]},
    "directory": {
        "en": ["page listing all employees", "public page of employees", "employees public list", "team page online", "find colleagues page", "public page listing employees"],
        "ar": ["صفحه بكل الموظفين", "صفحه عامه للموظفين", "قائمه عامه بالفريق"]},
    "activity_log": {
        "en": ["who deleted", "who removed", "who changed", "who did this", "history of admin changes", "what happened yesterday", "who deleted that employee"],
        "ar": ["من حذف", "من ازال", "من غير", "ماذا حدث امس", "تاريخ التغييرات"]},
    "plans_overview": {
        "en": ["price of the company plan", "company plan price", "cost of plan", "how much for company", "plan price", "what does the company plan cost"],
        "ar": ["سعر اشتراك الشركه", "كم تكلفه باقه الشركه", "سعر الباقه", "كم اشتراك الشركات"]},
    "seats_buy": {
        "en": ["ten more seats", "more seats needed", "need more seats", "extra seats", "we need ten more seats"],
        "ar": ["نحتاج مقاعد اكثر", "عشره مقاعد اضافيه", "مقاعد اضافيه"]},
    "invoices": {
        "en": ["last month invoice", "send me the invoice", "invoice for last month", "tax receipt", "send me last month's invoice", "previous invoice"],
        "ar": ["فاتوره الشهر الماضي", "ارسل لي الفاتوره", "وين اشوف الفواتير", "فواتيري"]},
    "cancel_renewal": {
        "en": ["dont want to be charged next year", "do not charge me again", "stop charging me", "no renewal", "do not renew", "i do not want to be charged next year", "dont charge me again"],
        "ar": ["الغي اشتراكي", "لا تخصموا مني مره ثانيه", "لا اريد الخصم السنه القادمه", "كيف الغي اشتراكي"]},
    "payment_method": {
        "en": ["credit card expired", "card expired", "new payment card", "expired card", "my credit card expired", "replace my payment card"],
        "ar": ["انتهت صلاحيه بطاقتي", "بطاقه دفع جديده", "بطاقه الدفع منتهيه"]},
    "upgrade_enterprise": {
        "en": ["enterprise features", "we want enterprise", "get enterprise", "we need enterprise", "go enterprise"],
        "ar": ["نريد enterprise", "ميزات المؤسسات", "الحصول على انتربرايز"]},
    "free_week": {
        "en": ["free trial", "trial period", "try it first", "try before paying", "can i get a free trial", "test it for free"],
        "ar": ["تجربه مجانيه", "اجرب قبل الدفع", "فتره تجريبيه"]},
    "plan_ended": {
        "en": ["subscription ended", "cards offline because the subscription ended", "my subscription ended", "plan has expired", "subscription ended cards are offline"],
        "ar": ["انتهى اشتراكي والبطاقات متوقفه", "الاشتراك انتهى"]},
    "change_password": {
        "en": ["set a new password", "choose a new password", "new password please"],
        "ar": ["اريد كلمه مرور جديده", "اختار كلمه مرور جديده"]},
    "forgot_password": {
        "en": ["reset email never came", "password reset email did not come", "reset email missing", "password reset email never came"],
        "ar": ["نسيت الباسورد", "رساله اعاده التعيين ما وصلت", "ايميل استرجاع الباسورد"]},
    "email_not_verified": {
        "en": ["verify link missing", "verify email link", "verification link missing", "the verify email link is missing", "no verify email"],
        "ar": ["رابط التحقق مفقود", "ما وصلني ايميل التحقق", "رابط تفعيل الايميل"]},
    "cannot_sign_in": {
        "en": ["wrong password but it is right", "says wrong password", "keeps saying wrong password", "keep getting wrong password", "password is right but cannot enter"],
        "ar": ["ما قدرت ادخل", "ما اقدر ادخل حسابي", "ما قدرت ادخل حسابي", "الباسورد صح ولا يدخل", "يقول كلمه المرور خطا"]},
    "two_step": {
        "en": ["secure my account", "authenticator", "more secure login", "protect my account", "secure my account with an authenticator"],
        "ar": ["احمي حسابي", "تطبيق المصادقه", "حمايه اضافيه لحسابي"]},
    "weekly_report": {
        "en": ["stop monday emails", "stop sending me emails", "monday emails", "weekly emails", "stop sending me monday emails", "no more weekly emails"],
        "ar": ["ايقاف ايميلات الاثنين", "لا ترسلوا لي ايميلات", "الغاء الرسائل الاسبوعيه"]},
    "privacy_export": {
        "en": ["everything you stored about me", "all my data", "what do you store about me", "data stored about me", "everything you have stored about me", "copy of all my information"],
        "ar": ["كل شيء مخزن عني", "جميع بياناتي", "ما الذي تخزنونه عني"]},
    "language_arabic": {
        "en": ["show website in arabic", "website in arabic", "app in arabic", "make the site arabic", "arabic version", "show the website in arabic", "switch language"],
        "ar": ["الموقع بالعربي", "اظهر الموقع بالعربيه", "نسخه عربيه", "غير اللغه"]},
    "integrations_webhooks": {
        "en": ["connect leads to hubspot", "send leads to hubspot", "hubspot", "leads to crm", "connect my leads to hubspot", "push leads to my system"],
        "ar": ["اربط العملاء مع هبسبوت", "هبسبوت", "ارسال العملاء الى crm", "ربط العملاء بنظامي"]},
    "chat_hours": {
        "en": ["chat says nobody online", "nobody is online", "chat unavailable", "chat offline", "the chat button says nobody is online", "live chat not available"],
        "ar": ["المحادثه تقول لا احد متصل", "لا احد متصل", "المحادثه غير متوفره"]},
    "qr_not_scanning": {
        "en": ["blank page after scanning", "qr gives blank page", "scanning shows empty page", "qr leads nowhere", "scanning my qr gives a blank page"],
        "ar": ["الرمز يفتح صفحه فارغه", "المسح يعطي صفحه بيضاء", "الرمز لا يوصل لشيء"]},
    "card_offline": {
        "en": ["link is not working", "people say my link doesnt work", "link broken", "link dead", "people say my link is not working", "my link stopped working"],
        "ar": ["الرابط لا يشتغل", "الناس يقولون الرابط لا يعمل", "رابطي توقف"]},
    "photo_upload_fails": {
        "en": ["picture keeps failing", "cannot upload picture", "upload keeps failing", "cannot upload my picture it keeps failing"],
        "ar": ["رفع الصوره يفشل دائما", "لا استطيع رفع صورتي"]},
    "photo_add": {
        "en": ["put my picture on the card", "where do i add my photo", "add my picture", "photo on my card"],
        "ar": ["احط صورتي على البطاقه", "ضع صورتي", "حط صوره", "اضع صوره على البطاقه"]},
}


def _merge(extra):
    for tid, more in extra.items():
        row = EXTRA.setdefault(tid, {"en": [], "ar": []})
        row["en"] = row["en"] + list(more.get("en", []))
        row["ar"] = row["ar"] + list(more.get("ar", []))


# Everyday sentences people write, grouped by the topic they belong to (kept in a second block so the first stays short).
_merge({
    "start_company": {"en": ["business cards for my salespeople", "cards for all my staff", "business cards for all my employees", "cards for my sales team", "business cards for everyone in my company"]},
    "start_employee": {"en": ["told me to sign up", "link they emailed", "hr sent me a link", "link from my company", "my company sent me a link to join"]},
    "page_styles": {"en": ["different look", "another look", "look for my page", "change the look of my page", "different look for my page", "new look for my card"]},
    "design_locked": {"en": ["all cards look the same", "cards look the same", "cannot edit the design", "cannot change the design", "cant edit design", "all our cards look the same and i cannot edit the design"]},
    "section_booking": {"en": ["+book time with me", "how do people book me", "book time with me from my card"]},
    "share_qr": {"en": ["phone camera", "scan with camera", "use camera to scan my card", "let someone scan my card", "give my card using their phone camera", "show my qr to someone"]},
    "contacts_manage": {"en": ["where does it go", "exchange form submissions", "fills in my form where does it go", "+when someone fills in my form", "where do the submissions land"]},
    "invite_people": {"en": ["add colleague to company", "add a colleague", "+add a colleague to the company", "add a coworker", "bring a colleague in"]},
    "remove_person": {"en": ["quit", "employee quit", "what to do with their card", "leaves the company", "employee is leaving", "someone quit"]},
    "directory": {"en": ["list of our team publicly", "public list of team", "list team publicly", "show a list of our team publicly", "publish our team list"]},
    "card_extras": {"en": ["video feature", "get the video feature", "feature for personal card", "extra feature for my card", "buy a feature", "unlock a feature"]},
    "devices_sessions": {"en": ["logged into my account", "which phones are logged in", "phones logged in", "devices logged in", "who is logged in to my account"]},
    "qr_not_scanning": {"en": ["+qr cannot scan", "qr code cannot be scanned", "printed qr cannot scan", "my printed qr does not work"],
                        "ar": ["لا تفتح عند المسح", "البطاقه لا تفتح عند مسح الرمز", "عند المسح لا يفتح", "المسح لا يفتح البطاقه"]},
    "logo_colours_wrong": {"en": ["pixelated", "low quality logo", "logo quality", "logo looks bad", "logo looks ugly", "logo looks pixelated", "blurry logo"]},
    "changes_not_showing": {"en": ["visitors see the old", "old text", "old version", "still shows old", "see the old text", "visitors still see old info"]},
    "analytics_overview": {"ar": ["من فتح بطاقتي", "من شاهد بطاقتي", "من زار بطاقتي", "اعرف من فتح بطاقتي", "كم مره فتحت بطاقتي"]},
    "contacts_visibility": {"en": ["+who can see my contacts", "who can see my leads", "who sees my leads"]},
    "start_personal": {"en": ["confused", "how does this work", "how does it all work", "im confused how does this whole thing work", "explain how this works"]},
    "roles_explained": {"en": ["owner and admin", "what is an owner", "admin and owner", "what is an owner and what is an admin", "what is an admin"]},
    "buttons_add": {"en": ["+put my phone number on the card", "phone number on the card", "number on my card"]},
    "cannot_sign_in": {"en": ["cant get into my account", "cannot get into my account", "locked out of my account", "unable to enter my account"],
                       "ar": ["لا استطيع الدخول الى حسابي", "مقفل علي الحساب"]},
    "dark_mode": {"ar": ["هل يوجد وضع ليلي", "وضع ليلي", "ثيم ليلي"]},
    "booking_manage": {"en": ["times for meetings", "available times for meetings", "set my available times"]},
})

_merge({
    "start_company": {"en": ["+add my company to the app", "employees get cards", "so employees get cards", "add my company so my employees get cards"]},
    "contacts_manage": {"en": ["see who contacted me", "see who reached out to me"]},
    "section_products": {"en": ["customers see my products", "customers pay", "products and pay", "pay on my card", "online payment for products", "customers see my products and pay"]},
    "section_map": {"en": ["+can people get directions", "directions to my clinic", "directions to my office", "people get directions to me"]},
    "departments": {"en": ["groups of staff", "put staff in groups", "staff groups with their own design", "groups with their own design", "put my staff in groups"]},
    "qr_not_scanning": {"en": ["+card does not open when scanned", "does not open when scanned", "not open when scanned", "opens nothing when scanned"]},
    "card_address": {"en": ["rename the link of my card", "rename my card link", "rename card address"]},
})
