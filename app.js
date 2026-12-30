import { GAME_CONFIG, firebaseConfig } from "./config.js";

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  getDatabase,
  ref,
  set,
  get,
  onValue,
  runTransaction
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

// ==============================
// 1. الاتصال بـ Firebase
// ==============================

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const database = getDatabase(firebaseApp);

let currentUser = null;
let firebaseReady = false;

let currentRoomCode = "";
let currentRoomRef = null;
let currentRole = null;
let stopRoomListener = null;
let gamePageOpened = false;

// تسجيل دخول اللاعب
async function initializePlayer() {
  try {
    const result = await signInAnonymously(auth);

    currentUser = result.user;
    firebaseReady = true;

    console.log("Firebase connected successfully");
    console.log("Player ID:", currentUser.uid);

  } catch (error) {
    console.error("Firebase error:", error);

    alert(
      "تعذّر الاتصال بـ Firebase.\n" +
      "تأكد من الإنترنت وإعدادات المشروع."
    );
  }
}

onAuthStateChanged(auth, user => {
  if (user) {
    currentUser = user;
    firebaseReady = true;
  }
});

initializePlayer();


// ==============================
// 2. التنقل بين الصفحات
// ==============================

const pages = document.querySelectorAll(".page");

function showPage(pageId) {
  pages.forEach(page => {
    page.classList.remove("active");
  });

  const target = document.getElementById(pageId);

  if (target) {
    target.classList.add("active");
    window.scrollTo(0, 0);
  }
}

// أزرار الرجوع
document.querySelectorAll(".back-btn").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

// الإعدادات
document.getElementById("settingsBtn").addEventListener("click", () => {
  showPage("settingsPage");
});


// ==============================
// 3. اختيار عدد الجولات
// ==============================

let selectedRounds = 5;

document.querySelectorAll(".round-option").forEach(button => {
  button.addEventListener("click", () => {

    document.querySelectorAll(".round-option").forEach(item => {
      item.classList.remove("selected");
    });

    button.classList.add("selected");

    selectedRounds = Number(button.dataset.rounds);
  });
});


// ==============================
// 4. الانتقال إلى إنشاء غرفة
// ==============================

document.getElementById("createBtn").addEventListener("click", () => {
  showPage("createPage");
});


// ==============================
// 5. إنشاء رمز الغرفة
// ==============================

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  let code = "";

  for (let i = 0; i < GAME_CONFIG.roomCodeLength; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }

  return code;
}


// ==============================
// 6. مراقبة الغرفة
// ==============================

function listenToRoom() {

  if (stopRoomListener) {
    stopRoomListener();
    stopRoomListener = null;
  }

  if (!currentRoomRef) return;

  stopRoomListener = onValue(currentRoomRef, snapshot => {

    const room = snapshot.val();

    if (!room) {
      alert("الغرفة لم تعد موجودة.");
      showPage("homePage");
      return;
    }

    const opponentStatus = document.getElementById("opponentStatus");

    if (room.player2Uid) {
      opponentStatus.textContent = "انضم اللاعب الثاني ✓";
    } else {
      opponentStatus.textContent = "بانتظار اللاعب...";
    }

    // إذا بدأ المضيف اللعبة، ينتقل اللاعبان
    if (room.status === "playing" && !gamePageOpened) {

      gamePageOpened = true;

      document.getElementById("roundNumber").textContent = "1";

      showPage("gamePage");

      console.log("Game started!");
    }
  });
}


// ==============================
// 7. إنشاء غرفة حقيقية
// ==============================

document.getElementById("confirmCreate").addEventListener("click", async () => {

  if (!firebaseReady || !currentUser) {
    alert("انتظر قليلاً حتى يتم الاتصال بالخادم.");
    return;
  }

  const createButton = document.getElementById("confirmCreate");

  createButton.disabled = true;
  createButton.textContent = "جارٍ إنشاء الغرفة...";

  try {

    let created = false;

    for (let attempt = 0; attempt < 5; attempt++) {

      const code = generateRoomCode();

      const roomRef = ref(database, "rooms/" + code);

      const existingRoom = await get(roomRef);

      if (existingRoom.exists()) {
        continue;
      }

      const roomData = {
        hostUid: currentUser.uid,
        rounds: selectedRounds,
        status: "waiting",
        createdAt: Date.now()
      };

      try {

        await set(roomRef, roomData);

        currentRoomCode = code;
        currentRoomRef = roomRef;
        currentRole = "host";

        created = true;

        break;

      } catch (error) {
        console.log("Room creation attempt failed:", error);
      }
    }

    if (!created) {
      throw new Error("ROOM_CREATION_FAILED");
    }

    document.getElementById("generatedCode").textContent =
      currentRoomCode;

    document.getElementById("opponentStatus").textContent =
      "بانتظار اللاعب...";

    gamePageOpened = false;

    listenToRoom();

    showPage("waitingPage");

    console.log("Room created:", currentRoomCode);

  } catch (error) {

    console.error("Create room error:", error);

    alert(
      "لم نتمكن من إنشاء الغرفة.\n" +
      "تحقق من قواعد قاعدة البيانات واتصال الإنترنت."
    );

  } finally {

    createButton.disabled = false;
    createButton.textContent = "إنشاء الغرفة";
  }
});


// ==============================
// 8. نسخ رمز الغرفة
// ==============================

document.getElementById("copyCodeBtn").addEventListener("click", async () => {

  if (!currentRoomCode) return;

  try {

    await navigator.clipboard.writeText(currentRoomCode);

    document.getElementById("copyCodeBtn").textContent = "تم النسخ ✓";

  } catch {

    alert(
      "تعذّر النسخ تلقائياً.\n" +
      "يمكنك نسخ الرمز يدوياً."
    );
  }
});


// ==============================
// 9. الانضمام إلى غرفة حقيقية
// ==============================

document.getElementById("joinBtn").addEventListener("click", async () => {

  if (!firebaseReady || !currentUser) {
    alert("انتظر قليلاً حتى يتم الاتصال بالخادم.");
    return;
  }

  const input = document.getElementById("roomCodeInput");

  const code = input.value.trim().toUpperCase();

  if (code.length !== GAME_CONFIG.roomCodeLength) {
    alert("أدخل رمزاً مكوّناً من 6 أحرف أو أرقام.");
    return;
  }

  const joinButton = document.getElementById("joinBtn");

  joinButton.disabled = true;
  joinButton.textContent = "جارٍ الانضمام...";

  try {

    const roomRef = ref(database, "rooms/" + code);

    const roomSnapshot = await get(roomRef);

    if (!roomSnapshot.exists()) {
      alert("هذه الغرفة غير موجودة.");
      return;
    }

    const room = roomSnapshot.val();

    if (room.status !== "waiting") {
      alert("هذه الغرفة لم تعد تستقبل لاعبين.");
      return;
    }

    if (room.hostUid === currentUser.uid) {
      alert("لا يمكنك الانضمام إلى غرفتك بنفس الحساب.");
      return;
    }

    const player2Ref = ref(
      database,
      "rooms/" + code + "/player2Uid"
    );

    // حجز مكان اللاعب الثاني بشكل آمن
    const result = await runTransaction(
      player2Ref,
      currentValue => {

        if (currentValue === null) {
          return currentUser.uid;
        }

        return;
      },
      {
        applyLocally: false
      }
    );

    if (!result.committed) {
      alert("الغرفة ممتلئة، يوجد لاعب آخر فيها.");
      return;
    }

    currentRoomCode = code;
    currentRoomRef = roomRef;
    currentRole = "guest";

    document.getElementById("generatedCode").textContent = code;

    document.getElementById("opponentStatus").textContent =
      "تم الانضمام، بانتظار بدء اللعبة...";

    gamePageOpened = false;

    listenToRoom();

    showPage("waitingPage");

    console.log("Successfully joined room:", code);

  } catch (error) {

    console.error("Join room error:", error);

    alert(
      "تعذّر الانضمام إلى الغرفة.\n" +
      "تحقق من الاتصال وقواعد Firebase."
    );

  } finally {

    joinButton.disabled = false;
    joinButton.textContent = "انضمام";
  }
});


// ==============================
// 10. بدء اللعبة من المضيف
// ==============================

document.getElementById("startPreviewBtn").addEventListener("click", async () => {

  if (!currentRoomRef || !currentRoomCode) {
    alert("لا توجد غرفة نشطة.");
    return;
  }

  if (currentRole !== "host") {
    alert("المضيف هو من يبدأ اللعبة.");
    return;
  }

  try {

    const roomSnapshot = await get(currentRoomRef);

    if (!roomSnapshot.exists()) {
      alert("الغرفة غير موجودة.");
      return;
    }

    const room = roomSnapshot.val();

    if (!room.player2Uid) {
      alert("انتظر حتى ينضم صديقك أولاً.");
      return;
    }

    if (room.status !== "waiting") {
      alert("اللعبة بدأت بالفعل.");
      return;
    }

    await set(
      ref(database, "rooms/" + currentRoomCode + "/status"),
      "playing"
    );

    console.log("Game status changed to playing.");

  } catch (error) {

    console.error("Start game error:", error);

    alert("تعذّر بدء اللعبة. تحقق من اتصال Firebase.");
  }
});


// ==============================
// 11. إرسال إجابة تجريبية
// ==============================

document.getElementById("submitAnswerBtn").addEventListener("click", () => {

  const answer = document.getElementById("answerInput").value.trim();

  const message = document.getElementById("answerMessage");

  if (!answer) {
    message.textContent = "اكتب إجابتك أولاً.";
    return;
  }

  message.textContent =
    "هذه إجابة تجريبية. سيتم ربطها بنظام الإجابات والذكاء الاصطناعي لاحقاً.";

  document.getElementById("submitAnswerBtn").disabled = true;

  document.getElementById("submitAnswerBtn").textContent =
    "تم إرسال الإجابة";
});