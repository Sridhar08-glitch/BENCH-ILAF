"""Common problems."""
from . import T

TOPICS = [
    T("qr_not_scanning",
      ("My QR code will not scan", "Check that the card is published first. Print the code at least 4 cm wide, with a dark code on a light background and some empty space around it. Do not stretch or recolour it too much. Test it with two phones. If it opens a paused page, the card is a draft or the plan has ended.",
       ["Publish the card.", "Download the QR again from Share (PNG or SVG).", "Print it at least 4 cm wide on a light background.", "Test it with the phone camera."]),
      ("رمز QR لا يُمسح", "تأكد أولًا أن البطاقة منشورة. اطبع الرمز بعرض 4 سم على الأقل بلون غامق على خلفية فاتحة مع مساحة فارغة حوله. لا تمدده ولا تغيّر ألوانه كثيرًا. جرّبه بهاتفين. وإن فتح صفحة متوقفة فالبطاقة مسودة أو انتهى الاشتراك.",
       ["انشر البطاقة.", "نزّل رمز QR من جديد من مشاركة (PNG أو SVG).", "اطبعه بعرض 4 سم على الأقل على خلفية فاتحة.", "جرّبه بكاميرا الهاتف."]),
      ["qr not scanning", "qr code not working", "cannot scan qr", "qr does not open", "scan fails", "qr shows nothing", "qr is blurry", "qr too small", "phone cannot read qr", "qr leads to error", "qr code problem", "qr page not found"],
      ["رمز qr لا يمسح", "الكيو ار لا يعمل", "لا استطيع مسح الرمز", "الرمز لا يفتح", "الرمز غير واضح", "الرمز صغير", "الهاتف لا يقرا الرمز", "الرمز يعطي خطا", "مشكله في الرمز", "الباركود ما يشتغل"],
      links=("share", "cards"), related=("share_qr", "card_offline", "publish_card"), area="problems"),

    T("card_offline",
      ("My card is not visible or paused", "Check three things. Is it published? A draft is only visible to you; press Publish. Is it suspended? A company admin may have suspended it, so ask them to restore it. Has the plan ended? Cards stay online for a short grace period after it ends, then go offline until the owner renews in Plan and billing. Old links keep working if you change the card address.",
       ["Open Cards and look at the status of the card.", "Press Publish if it is a draft.", "If it is suspended, ask your company admin.", "If the plan ended, the owner renews in Plan and billing."]),
      ("بطاقتي غير ظاهرة أو متوقفة", "تحقق من ثلاثة أمور. هل هي منشورة؟ المسودة لا يراها غيرك، فاضغط نشر. هل هي موقوفة؟ قد يكون مسؤول الشركة أوقفها فاطلب منه استعادتها. هل انتهى الاشتراك؟ تبقى البطاقات متاحة فترة سماح قصيرة بعد انتهائه ثم تتوقف حتى يجدد المالك من الاشتراك والفوترة. تبقى الروابط القديمة تعمل إذا غيّرت عنوان البطاقة.",
       ["افتح البطاقات وانظر إلى حالة البطاقة.", "اضغط نشر إن كانت مسودة.", "إن كانت موقوفة فاسأل مسؤول شركتك.", "إن انتهى الاشتراك فيجدد المالك من الاشتراك والفوترة."]),
      ["card offline", "card not visible", "card paused", "paused page", "my card shows paused", "card not showing", "link shows error", "card disappeared", "card suspended", "card not found", "page not found", "my link does not work", "card went offline after plan ended", "people cannot see my card", "card not loading"],
      ["البطاقه متوقفه", "بطاقتي لا تظهر", "صفحه متوقفه", "البطاقه لا تفتح", "الرابط لا يعمل", "بطاقتي اختفت", "البطاقه موقوفه", "الصفحه غير موجوده", "توقفت البطاقه بعد انتهاء الاشتراك", "الناس لا يرون بطاقتي", "البطاقه لا تحمل", "بطاقتي غير ظاهره"],
      links=("cards", "billing"), related=("publish_card", "plan_ended", "qr_not_scanning"), area="problems"),

    T("photo_upload_fails",
      ("My picture will not upload", "Use a JPG, PNG or WebP picture that is not very large. Try a smaller one, or take a screenshot of it and upload that. Check your connection and try again. For a video, use an MP4 under the size limit shown. If your company locked photos, you send the change for approval.",
       ["Use a JPG, PNG or WebP file.", "Try a smaller picture.", "Check your internet and try again.", "If it still fails, send us a support message."]),
      ("صورتي لا تُرفع", "استخدم صورة بصيغة JPG أو PNG أو WebP وليست كبيرة جدًا. جرّب صورة أصغر أو التقط لقطة شاشة لها وارفعها. تحقق من اتصالك وحاول مرة أخرى. وللفيديو استخدم MP4 أقل من الحد الظاهر. إن قفلت شركتك الصور فأرسل التغيير للموافقة.",
       ["استخدم ملف JPG أو PNG أو WebP.", "جرّب صورة أصغر.", "تحقق من الإنترنت وحاول مرة أخرى.", "إن استمر الفشل فأرسل رسالة إلى الدعم."]),
      ["photo not uploading", "picture upload failed", "cannot upload photo", "image too big", "upload error", "photo wont upload", "upload failed", "file too large", "picture not saving", "photo upload problem", "image will not upload", "video upload failed", "logo upload failed"],
      ["الصوره لا ترفع", "فشل رفع الصوره", "تعذر رفع الصوره", "الصوره كبيره", "لا اقدر ارفع صوره", "خطا في رفع الصوره", "الصوره لا تحفظ", "مشكله في رفع الصور", "فشل رفع الفيديو", "فشل رفع الشعار", "الملف كبير"],
      links=("cards", "support_new"), related=("photo_add", "section_video", "contact_support"), area="problems"),

    T("logo_colours_wrong",
      ("The logo or colours look wrong", "No logo yet? Cards show a monogram until you add one in Brand center, Look. A hard-to-see logo needs the backing chip set in the Logo step. Upload a larger PNG, JPG or WebP (a transparent background looks best) if it is blurry. If text is hard to read, your two brand colours are turned into a readable palette; try Light or Dark card mode, and check the sample employee card after each change.",
       ["Open Brand center, Look.", "Check the logo, its size and the backing chip.", "Try Light or Dark card mode.", "Open the sample employee card in a new tab to check."]),
      ("الشعار أو الألوان تبدو خاطئة", "لا يوجد شعار بعد؟ تعرض البطاقات حرفًا مركبًا حتى تضيف شعارًا من مركز الهوية، المظهر. الشعار الصعب الرؤية يحتاج ضبط الخلفية خلفه في خطوة الشعار. ارفع صورة PNG أو JPG أو WebP أكبر (والخلفية الشفافة أفضل) إن كان غير واضح. وإن كان النص صعب القراءة فلونا علامتك يتحولان إلى لوحة مقروءة، جرّب نمط البطاقة الفاتح أو الداكن وراجع بطاقة الموظف النموذجية بعد كل تغيير.",
       ["افتح مركز الهوية، المظهر.", "تحقق من الشعار وحجمه وخلفيته.", "جرّب نمط البطاقة الفاتح أو الداكن.", "افتح بطاقة الموظف النموذجية في تبويب جديد للتحقق."]),
      ["logo looks wrong", "logo blurry", "logo too small", "logo hard to see", "colours look wrong", "colors are hard to read", "text hard to read", "logo wrong place", "logo cut off", "logo missing", "monogram instead of logo", "brand colours not applied"],
      ["الشعار يبدو خاطئا", "الشعار غير واضح", "الشعار صغير", "الالوان تبدو خاطئه", "النص صعب القراءه", "الشعار في مكان خاطئ", "الشعار مقطوع", "الشعار مفقود", "الوان العلامه لا تظهر", "حرف بدل الشعار"],
      links=("brand_look",), related=("brand_look", "colours_fonts"), needs=("company", "manager"), alt={"en": "Ask your company admin to check the logo in Brand center.", "ar": "اطلب من مسؤول شركتك مراجعة الشعار في مركز الهوية."}, area="problems"),

    T("changes_not_showing",
      ("My changes do not show on the card", "Changes save as you type, and the pill at the top shows when everything is saved. If your card is a draft, only you can see it. If your company asks for approval, the old value stays until an admin approves. Reload the card page, since phones may keep an older copy for a moment.",
       ["Wait for the saved pill in the editor.", "Check the card is published.", "Check if the change is waiting for approval.", "Reload the card page."]),
      ("تغييراتي لا تظهر على البطاقة", "تُحفظ التغييرات أثناء الكتابة وتبين الشارة في الأعلى متى تم حفظ كل شيء. إن كانت بطاقتك مسودة فلا يراها غيرك. وإن طلبت شركتك الموافقة تبقى القيمة القديمة حتى يوافق مسؤول. أعد تحميل صفحة البطاقة لأن الهواتف قد تحتفظ بنسخة أقدم لحظة.",
       ["انتظر ظهور شارة تم الحفظ في المحرر.", "تحقق أن البطاقة منشورة.", "تحقق هل التغيير بانتظار الموافقة.", "أعد تحميل صفحة البطاقة."]),
      ["changes not showing", "update not visible", "edit not saved", "card not updating", "old info still showing", "my changes disappeared", "changes not saved", "card shows old photo", "i updated but nothing changed", "not saving"],
      ["التغييرات لا تظهر", "التعديل لا يظهر", "التعديل لم يحفظ", "البطاقه لا تتحدث", "المعلومات القديمه ما زالت تظهر", "تغييراتي اختفت", "لم يتم الحفظ", "عدلت ولم يتغير شيء", "لا يحفظ"],
      links=("cards",), related=("employee_approval", "publish_card"), area="problems"),
]
