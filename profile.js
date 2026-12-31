import { getApps, getApp, initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { firebaseConfig } from "./config.js";

import {
  getAuth,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);

let currentUser = null;
let selectedAvatar = 1;
let savedAvatar = 1;
let currentFriendsTab = "friends";
let previousProfilePage = "profilePage";

const $ = id => document.getElementById(id);
const avatarPath = number =>
  `avatars/avatars_${String(number).padStart(2, "0")}.jpg`;

function getAvatarNumber(url) {
  const match = String(url || "").match(/avatars_(\d{2})\.jpg$/);
  if (!match) return 1;
  const number = Number(match[1]);
  return number >= 1 && number <= 20 ? number : 1;
}

function isPermanentUser() {
  return Boolean(currentUser && !currentUser.isAnonymous);
}

function makeElement(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== "") element.textContent = text;
  return element;
}

function showPage(id) {
  document.querySelectorAll(".page").forEach(page =>
    page.classList.remove("active")
  );
  const page = $(id);
  if (page) page.classList.add("active");
  window.scrollTo(0, 0);
}

function showProfileMessage(message) {
  const element = $("avatarMessage");
  if (element) element.textContent = message;
}

function showFriendsMessage(message) {
  const element = $("friendsMessage");
  if (element) element.textContent = message;
}

function showFriendsPage(tab = "friends") {
  if (!isPermanentUser()) {
    alert("نظام الأصدقاء متاح للحسابات الدائمة فقط.");
    return;
  }

  currentFriendsTab = tab;
  showPage("friendsPage");
  renderFriendsTabs();
  loadFriendsPage();
}

function openProfilePage() {
  showPage("profilePage");
  loadProfile();
}

// =====================================
// معرض الصور
// =====================================

function renderAvatarGallery() {
  const gallery = $("avatarGallery");
  if (!gallery) return;

  gallery.replaceChildren();

  for (let number = 1; number <= 20; number++) {
    const button = makeElement("button", "avatar-choice");
    button.type = "button";

    if (number === selectedAvatar) button.classList.add("selected");

    const image = document.createElement("img");
    image.src = avatarPath(number);
    image.alt = `الصورة الشخصية ${number}`;
    image.loading = "lazy";

    button.appendChild(image);

    button.addEventListener("click", () => {
      if (!isPermanentUser()) {
        showProfileMessage("اختيار الصورة متاح للحسابات الدائمة فقط.");
        return;
      }

      selectedAvatar = number;
      $("profileAvatar").src = avatarPath(number);
      renderAvatarGallery();
      showProfileMessage("اخترت الصورة. اضغط حفظ الصورة لتثبيتها.");
    });

    gallery.appendChild(button);
  }
}

// =====================================
// إحصائيات البروفايل الخاص
// =====================================

function renderStats(profile, friendsCount = 0) {
  $("profileFriendsCount").textContent =
    isPermanentUser() ? String(friendsCount) : "—";

  $("profilePlaytime").textContent =
    isPermanentUser()
      ? `${Math.floor(Number(profile.playTimeSeconds || 0) / 3600)} ساعة`
      : "—";

  $("profileIQ").textContent =
    isPermanentUser()
      ? (Number(profile.totalRarity || 0) / 1000).toFixed(3)
      : "—";
}

// =====================================
// تحميل البروفايل الخاص
// =====================================

async function loadProfile() {
  if (!currentUser || currentUser.isAnonymous) {
    $("profileName").textContent = currentUser?.displayName || "زائر";
    $("profileUsername").textContent = "حساب ضيف";
    $("profileAvatar").src = avatarPath(1);

    selectedAvatar = savedAvatar = 1;
    renderAvatarGallery();
    renderStats({}, 0);

    $("saveAvatarBtn").disabled = true;
    $("profileFriendsCount").textContent = "—";
    showProfileMessage("سجّل الدخول بحساب دائم لتفعيل الملف الشخصي.");
    return;
  }

  try {
    const snapshot = await get(ref(database, `profiles/${currentUser.uid}`));
    const profile = snapshot.val();

    if (!profile) {
      $("profileName").textContent = currentUser.displayName || "لا يوجد اسم";
      $("profileUsername").textContent = "لم يتم إنشاء ملف شخصي";
      renderStats({}, 0);
      $("saveAvatarBtn").disabled = true;
      showProfileMessage("لم يتم العثور على بيانات الملف الشخصي.");
      return;
    }

    $("profileName").textContent =
      profile.displayName || currentUser.displayName || "لا يوجد اسم";

    $("profileUsername").textContent =
      profile.username ? `@${profile.username}` : "لا يوجد اسم مستخدم";

    savedAvatar = getAvatarNumber(profile.avatarUrl);
    selectedAvatar = savedAvatar;
    $("profileAvatar").src = avatarPath(savedAvatar);

    $("saveAvatarBtn").disabled = false;
    renderAvatarGallery();

    const friendsSnapshot = await get(ref(database, `friends/${currentUser.uid}`));
    const friends = friendsSnapshot.val() || {};
    const count = Object.values(friends).filter(value => value === true).length;

    renderStats(profile, count);
    showProfileMessage("يمكنك اختيار صورة من الصور العشرين.");
  } catch (error) {
    console.error("Profile loading error:", error);
    showProfileMessage("تعذّر تحميل الملف الشخصي. تحقق من الاتصال.");
  }
}

// =====================================
// حفظ الصورة
// =====================================

$("saveAvatarBtn").addEventListener("click", async () => {
  if (!isPermanentUser()) {
    showProfileMessage("يجب استخدام حساب دائم لحفظ الصورة.");
    return;
  }

  const button = $("saveAvatarBtn");
  button.disabled = true;
  button.textContent = "جارٍ الحفظ...";

  try {
    await set(
      ref(database, `profiles/${currentUser.uid}/avatarUrl`),
      avatarPath(selectedAvatar)
    );

    savedAvatar = selectedAvatar;
    showProfileMessage("تم حفظ الصورة الشخصية بنجاح.");
  } catch (error) {
    console.error(error);
    showProfileMessage("تعذّر حفظ الصورة. تحقق من قواعد Firebase.");
  } finally {
    button.disabled = !isPermanentUser();
    button.textContent = "حفظ الصورة";
  }
});

// =====================================
// بطاقة اللاعب
// =====================================

function renderPlayerCard(profile, uid, actionText = "", action = null) {
  const card = makeElement("div", "friend-card");

  const openButton = makeElement("button", "friend-profile-open");
  openButton.type = "button";
  openButton.setAttribute("aria-label", "فتح الملف الشخصي");

  const image = document.createElement("img");
  image.src = avatarPath(getAvatarNumber(profile.avatarUrl));
  image.alt = "صورة اللاعب";
  image.className = "friend-avatar";

  const info = makeElement("div", "friend-card-info");
  info.appendChild(
    makeElement("strong", "", profile.displayName || "لاعب")
  );
  info.appendChild(
    makeElement("small", "", `@${profile.username || "unknown"}`)
  );

  openButton.append(image, info);
  openButton.addEventListener("click", () => openPublicProfile(uid));

  card.appendChild(openButton);

  if (actionText && action) {
    const button = makeElement("button", "secondary-btn", actionText);
    button.type = "button";
    button.addEventListener("click", action);
    card.appendChild(button);
  }

  return card;
}

// =====================================
// صفحة الأصدقاء والتبويبات
// =====================================

function renderFriendsTabs() {
  const container = $("friendsTabs");
  if (!container) return;

  container.replaceChildren();

  const friendsTab = makeElement("button", "friends-tab", "الأصدقاء");
  const requestsTab = makeElement("button", "friends-tab", "طلبات الصداقة");

  friendsTab.type = requestsTab.type = "button";

  if (currentFriendsTab === "friends") friendsTab.classList.add("active");
  if (currentFriendsTab === "requests") requestsTab.classList.add("active");

  friendsTab.addEventListener("click", () => {
    currentFriendsTab = "friends";
    renderFriendsTabs();
    loadFriendsPage();
  });

  requestsTab.addEventListener("click", () => {
    currentFriendsTab = "requests";
    renderFriendsTabs();
    loadFriendsPage();
  });

  container.append(friendsTab, requestsTab);
}

async function loadFriendsPage() {
  if (!isPermanentUser()) return;

  const list = $("friendsPageList");
  const title = $("friendsPageTitle");
  const searchPanel = $("friendsSearchPanel");

  list.replaceChildren();

  if (currentFriendsTab === "friends") {
    title.textContent = "قائمة الأصدقاء";
    searchPanel.style.display = "block";

    try {
      const snapshot = await get(ref(database, `friends/${currentUser.uid}`));
      const friends = snapshot.val() || {};
      const entries = Object.entries(friends).filter(([, value]) => value === true);

      if (!entries.length) {
        list.appendChild(makeElement("p", "empty-state", "لم تضف أي أصدقاء بعد."));
      }

      for (const [uid] of entries) {
        const profileSnapshot = await get(ref(database, `profiles/${uid}`));
        if (!profileSnapshot.exists()) continue;

        list.appendChild(
          renderPlayerCard(profileSnapshot.val(), uid, "إزالة", () =>
            removeFriend(uid)
          )
        );
      }
    } catch (error) {
      console.error(error);
      list.appendChild(makeElement("p", "empty-state", "تعذّر تحميل الأصدقاء."));
    }
  } else {
    title.textContent = "طلبات الصداقة الواردة";
    searchPanel.style.display = "none";

    try {
      const snapshot = await get(
        ref(database, `friendRequests/${currentUser.uid}`)
      );

      const requests = snapshot.val() || {};
      const entries = Object.entries(requests);

      if (!entries.length) {
        list.appendChild(makeElement("p", "empty-state", "لا توجد طلبات صداقة حالياً."));
      }

      for (const [senderUid] of entries) {
        const profileSnapshot = await get(ref(database, `profiles/${senderUid}`));
        if (!profileSnapshot.exists()) continue;

        const profile = profileSnapshot.val();
        const card = renderPlayerCard(profile, senderUid);

        const accept = makeElement("button", "secondary-btn", "قبول");
        const reject = makeElement("button", "danger-btn", "رفض");

        accept.addEventListener("click", () => acceptRequest(senderUid));
        reject.addEventListener("click", () => rejectRequest(senderUid));

        card.append(accept, reject);
        list.appendChild(card);
      }
    } catch (error) {
      console.error(error);
      list.appendChild(makeElement("p", "empty-state", "تعذّر تحميل الطلبات."));
    }
  }
}

// =====================================
// البحث عن لاعب
// =====================================

async function searchPlayer() {
  if (!isPermanentUser()) return;

  const input = $("friendsSearchInput");
  const results = $("friendsSearchResults");
  const message = $("friendsMessage");

  const username = input.value.trim().replace(/^@/, "").toLowerCase();
  results.replaceChildren();

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    message.textContent = "أدخل اسم مستخدم صحيحاً.";
    return;
  }

  const button = $("friendsSearchButton");
  button.disabled = true;
  message.textContent = "جارٍ البحث...";

  try {
    const usernameSnapshot = await get(ref(database, `usernames/${username}`));

    if (!usernameSnapshot.exists()) {
      message.textContent = "لم يتم العثور على هذا اللاعب.";
      return;
    }

    const uid = usernameSnapshot.val();

    if (uid === currentUser.uid) {
      message.textContent = "هذا اسم المستخدم الخاص بك.";
      return;
    }

    const profileSnapshot = await get(ref(database, `profiles/${uid}`));

    if (!profileSnapshot.exists()) {
      message.textContent = "لم يتم العثور على ملف اللاعب.";
      return;
    }

    const profile = profileSnapshot.val();

    const friendsSnapshot = await get(
      ref(database, `friends/${currentUser.uid}/${uid}`)
    );

    if (friendsSnapshot.val() === true) {
      message.textContent = "هذا اللاعب موجود في قائمة أصدقائك.";
      results.appendChild(renderPlayerCard(profile, uid));
      return;
    }

    const incomingSnapshot = await get(
      ref(database, `friendRequests/${currentUser.uid}/${uid}`)
    );

    if (incomingSnapshot.exists()) {
      message.textContent = "هذا اللاعب أرسل لك طلب صداقة.";
      results.appendChild(renderPlayerCard(profile, uid));
      return;
    }

    const outgoingSnapshot = await get(
      ref(database, `friendRequests/${uid}/${currentUser.uid}`)
    );

    if (outgoingSnapshot.exists()) {
      message.textContent = "لقد أرسلت طلب صداقة لهذا اللاعب مسبقاً.";
      results.appendChild(renderPlayerCard(profile, uid));
      return;
    }

    const card = renderPlayerCard(profile, uid);
    const sendButton = makeElement("button", "secondary-btn", "إرسال طلب صداقة");

    sendButton.addEventListener("click", () => sendFriendRequest(uid));
    card.appendChild(sendButton);
    results.appendChild(card);
    message.textContent = "تم العثور على اللاعب.";
  } catch (error) {
    console.error(error);
    message.textContent = "حدث خطأ أثناء البحث. تحقق من قواعد Firebase.";
  } finally {
    button.disabled = false;
  }
}

$("friendsSearchButton").addEventListener("click", searchPlayer);

$("friendsSearchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") searchPlayer();
});

// =====================================
// إرسال طلب صداقة
// =====================================

async function sendFriendRequest(targetUid) {
  if (!isPermanentUser()) return;

  try {
    const existing = await get(
      ref(database, `friends/${currentUser.uid}/${targetUid}`)
    );

    if (existing.val() === true) {
      showFriendsMessage("هذا اللاعب صديقك بالفعل.");
      return;
    }

    const incoming = await get(
      ref(database, `friendRequests/${currentUser.uid}/${targetUid}`)
    );

    if (incoming.exists()) {
      await acceptRequest(targetUid);
      return;
    }

    await set(
      ref(database, `friendRequests/${targetUid}/${currentUser.uid}`),
      { createdAt: Date.now() }
    );

    showFriendsMessage("تم إرسال طلب الصداقة.");
  } catch (error) {
    console.error(error);
    showFriendsMessage("تعذّر إرسال الطلب. تحقق من قواعد Firebase.");
  }
}

// =====================================
// قبول ورفض الطلبات
// =====================================

async function acceptRequest(senderUid) {
  if (!isPermanentUser()) return;

  try {
    const requestRef = ref(
      database,
      `friendRequests/${currentUser.uid}/${senderUid}`
    );

    const snapshot = await get(requestRef);

    if (!snapshot.exists()) {
      showFriendsMessage("الطلب لم يعد موجوداً.");
      await loadFriendsPage();
      return;
    }

    const changes = {};
    changes[`friends/${currentUser.uid}/${senderUid}`] = true;
    changes[`friends/${senderUid}/${currentUser.uid}`] = true;
    changes[`friendRequests/${currentUser.uid}/${senderUid}`] = null;

    await update(ref(database), changes);
    showFriendsMessage("تم قبول طلب الصداقة.");
    await loadFriendsPage();
  } catch (error) {
    console.error(error);
    showFriendsMessage("تعذّر قبول الطلب. تحقق من قواعد Firebase.");
  }
}

async function rejectRequest(senderUid) {
  if (!isPermanentUser()) return;

  try {
    await remove(
      ref(database, `friendRequests/${currentUser.uid}/${senderUid}`)
    );

    showFriendsMessage("تم رفض الطلب.");
    await loadFriendsPage();
  } catch (error) {
    console.error(error);
    showFriendsMessage("تعذّر رفض الطلب.");
  }
}

// =====================================
// إزالة صديق
// =====================================

async function removeFriend(friendUid) {
  if (!isPermanentUser()) return;
  if (!confirm("هل تريد إزالة هذا اللاعب من قائمة أصدقائك؟")) return;

  try {
    const changes = {};
    changes[`friends/${currentUser.uid}/${friendUid}`] = null;
    changes[`friends/${friendUid}/${currentUser.uid}`] = null;

    await update(ref(database), changes);
    showFriendsMessage("تمت إزالة الصديق.");
    await loadFriendsPage();
    await loadProfile();
  } catch (error) {
    console.error(error);
    showFriendsMessage("تعذّرت إزالة الصديق.");
  }
}

// =====================================
// البروفايل العام
// =====================================

async function openPublicProfile(uid) {
  if (!uid) return;

  previousProfilePage = $("friendsPage").classList.contains("active")
    ? "friendsPage"
    : "profilePage";

  showPage("publicProfilePage");

  $("publicProfileName").textContent = "جارٍ التحميل...";
  $("publicProfileUsername").textContent = "";
  $("publicProfileAvatar").src = avatarPath(1);
  $("publicProfileFriendsCount").textContent = "—";
  $("publicProfilePlaytime").textContent = "—";
  $("publicProfileIQ").textContent = "—";
  $("publicProfileFriends").replaceChildren();

  try {
    const profileSnapshot = await get(ref(database, `profiles/${uid}`));

    if (!profileSnapshot.exists()) {
      $("publicProfileName").textContent = "اللاعب غير موجود";
      return;
    }

    const profile = profileSnapshot.val();

    $("publicProfileName").textContent =
      profile.displayName || "لاعب";

    $("publicProfileUsername").textContent =
      profile.username ? `@${profile.username}` : "";

    $("publicProfileAvatar").src =
      avatarPath(getAvatarNumber(profile.avatarUrl));

    $("publicProfilePlaytime").textContent =
      `${Math.floor(Number(profile.playTimeSeconds || 0) / 3600)} ساعة`;

    $("publicProfileIQ").textContent =
      (Number(profile.totalRarity || 0) / 1000).toFixed(3);

    const friendsSnapshot = await get(ref(database, `friends/${uid}`));
    const friends = friendsSnapshot.val() || {};
    const entries = Object.entries(friends).filter(([, value]) => value === true);

    $("publicProfileFriendsCount").textContent = String(entries.length);

    const friendsContainer = $("publicProfileFriends");

    if (!entries.length) {
      friendsContainer.appendChild(
        makeElement("p", "empty-state", "هذا اللاعب لا يملك أصدقاء بعد.")
      );
    }

    for (const [friendUid] of entries) {
      const friendSnapshot = await get(
        ref(database, `profiles/${friendUid}`)
      );

      if (!friendSnapshot.exists()) continue;

      friendsContainer.appendChild(
        renderPlayerCard(friendSnapshot.val(), friendUid)
      );
    }
  } catch (error) {
    console.error("Public profile error:", error);
    $("publicProfileName").textContent = "تعذّر تحميل الملف الشخصي.";
  }
}

// =====================================
// أزرار التنقل
// =====================================

$("profileBtn").addEventListener("click", openProfilePage);

$("profileBackBtn").addEventListener("click", () => {
  showPage("homePage");
});

$("profileFriendsCount").closest(".profile-stat-card")
  .addEventListener("click", () => showFriendsPage("friends"));

$("friendsBackBtn").addEventListener("click", () => {
  showPage("profilePage");
});

$("publicProfileBackBtn").addEventListener("click", () => {
  showPage(previousProfilePage);
});

// =====================================
// حالة تسجيل الدخول
// =====================================

onAuthStateChanged(auth, user => {
  currentUser = user;

  if ($("profilePage").classList.contains("active")) {
    loadProfile();
  }

  if ($("friendsPage").classList.contains("active") && !isPermanentUser()) {
    showPage("homePage");
  }
});

console.log("Profile, friends and public profiles initialized.");