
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

// =====================================
// 1. Firebase
// =====================================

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

// =====================================
// 2. إعدادات المباراة
// =====================================

let selectedMode = "classic";
let selectedRounds = 5;
let selectedAnswerTime = 40;

const modeNames = {
  classic: "كلاسيكي",
  geography: "جغرافيا",
  anime: "أنمي",
  sports: "رياضة",
  history: "تاريخ",
  science: "علوم",
  animals: "حيوانات",
  gaming: "ألعاب إلكترونية",
  movies: "أفلام ومسلسلات",
  culture: "ثقافة وتفكير"
};

// تسجيل اللاعب
async function initializePlayer() {
  try {
    const result = await signInAnonymously(auth);

    currentUser = result.user;
    firebaseReady = true;

    console.log("Firebase connected successfully");
    console.log("Player ID:", currentUser.uid);

  } catch (error) {
    console.error("Firebase error:", error);

    alert("تعذّر الاتصال بـ Firebase. تحقق من الإنترنت.");
  }
}

onAuthStateChanged(auth, user => {
  if (user) {
    currentUser = user;
    firebaseReady = true;
  }
});

initializePlayer();

// =====================================
// 3. التنقل
// =====================================

const pages = document.querySelectorAll(".page");

function showPage(pageId) {
  pages.forEach(page => page.classList.remove("active"));

  const target = document.getElementById(pageId);

  if (target) {
    target.classList.add("active");
    window.scrollTo(0, 0);
  }
}

document.querySelectorAll(".back-btn").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

document.getElementById("settingsBtn").addEventListener("click", () => {
  showPage("settingsPage");
});

document.getElementById("createBtn").addEventListener("click", () => {
  showPage("createPage");
});

// =====================================
// 4. اختيار وضع اللعب
// =====================================

const modeButtons = document.querySelectorAll(".mode-option");

modeButtons.forEach(button => {
  button.addEventListener("click", () => {

    modeButtons.forEach(item => {
      item.classList.remove("selected");
    });

    button.classList.add("selected");

    selectedMode = button.dataset.mode;

    console.log("Selected mode:", selectedMode);
  });
});

// =====================================
// 5. اختيار عدد الجولات
// =====================================

const roundButtons = document.querySelectorAll(
  "#createPage .round-option"
);

roundButtons.forEach(button => {
  button.addEventListener("click", () => {

    roundButtons.forEach(item => {
      item.classList.remove("selected");
    });

    button.classList.add("selected");

    selectedRounds = Number(button.dataset.rounds);

    console.log("Selected rounds:", selectedRounds);
  });
});

// =====================================
// 6. اختيار مدة الإجابة
// =====================================

const timeButtons = document.querySelectorAll(".time-option");

timeButtons.forEach(button => {
  button.addEventListener("click", () => {

    timeButtons.forEach(item => {
      item.classList.remove("selected");
    });

    button.classList.add("selected");

    selectedAnswerTime = Number(button.dataset.time);

    console.log("Selected answer time:", selectedAnswerTime);
  });
});

// =====================================
// 7. رمز الغرفة
// =====================================

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  let code = "";

  for (let i = 0; i < GAME_CONFIG.roomCodeLength; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }

  return code;
}

// =====================================
// 8. مراقبة الغرفة
// =====================================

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

    // عرض إعدادات الغرفة المستلمة
    selectedMode = room.mode || "classic";
    selectedRounds = room.rounds || 5;
    selectedAnswerTime = room.answerTime || 40;

    // بدء المباراة عند تغيير الحالة
    if (room.status === "playing" && !gamePageOpened) {

      gamePageOpened = true;

      document.getElementById("roundNumber").textContent = "1";

      const timerValue = document.getElementById("timerValue");

      if (timerValue) {
        timerValue.textContent = selectedAnswerTime;
      }

      showPage("gamePage");

      console.log("Game started!");
      console.log("Mode:", selectedMode);
      console.log("Rounds:", selectedRounds);
      console.log("Time:", selectedAnswerTime);
    }
  });
}

// =====================================
// 9. إنشاء غرفة حقيقية
// =====================================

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

      if (existingRoom.exists()) continue;

      const roomData = {
        hostUid: currentUser.uid,
        rounds: selectedRounds,
        mode: selectedMode,
        answerTime: selectedAnswerTime,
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
        console.error("Room creation attempt:", error);
      }
    }

    if (!created) {
      throw new Error("ROOM_CREATION_FAILED");
    }

    document.getElementById("generatedCode").textContent =
      currentRoomCode;

    document.getElementById("opponentStatus").textContent =
      "بانتظار اللاعب...";

    const waitingNote = document.querySelector(".waiting-note");

    if (waitingNote) {
      waitingNote.textContent =
        "الغرفة متصلة بالإنترنت. بانتظار انضمام صديقك.";
    }

    gamePageOpened = false;

    listenToRoom();

    showPage("waitingPage");

    console.log("Room created:", currentRoomCode);
    console.log("Room settings:", {
      mode: selectedMode,
      rounds: selectedRounds,
      answerTime: selectedAnswerTime
    });

  } catch (error) {

    console.error("Create room error:", error);

    alert("لم نتمكن من إنشاء الغرفة. تحقق من اتصال Firebase.");

  } finally {

    createButton.disabled = false;
    createButton.textContent = "إنشاء الغرفة";
  }
});

// =====================================
// 10. نسخ رمز الغرفة
// =====================================

document.getElementById("copyCodeBtn").addEventListener("click", async () => {

  if (!currentRoomCode) return;

  try {

    await navigator.clipboard.writeText(currentRoomCode);

    document.getElementById("copyCodeBtn").textContent = "تم النسخ ✓";

  } catch {

    alert("تعذّر النسخ تلقائياً. انسخ الرمز يدوياً.");
  }
});

// =====================================
// 11. الانضمام إلى غرفة
// =====================================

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

    const result = await runTransaction(
      player2Ref,
      currentValue => {
        if (currentValue === null) {
          return currentUser.uid;
        }

        return;
      },
      { applyLocally: false }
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

    const waitingNote = document.querySelector(".waiting-note");

    if (waitingNote) {
      waitingNote.textContent =
        "تم الاتصال بالغرفة. بانتظار المضيف لبدء المباراة.";
    }

    gamePageOpened = false;

    listenToRoom();

    showPage("waitingPage");

    console.log("Joined room:", code);

  } catch (error) {

    console.error("Join room error:", error);

    alert("تعذّر الانضمام إلى الغرفة. تحقق من الاتصال والقواعد.");

  } finally {

    joinButton.disabled = false;
    joinButton.textContent = "دخول الغرفة ←";
  }
});

// =====================================
// 12. بدء المباراة
// =====================================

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

    console.log("Game started.");

  } catch (error) {

    console.error("Start game error:", error);

    alert("تعذّر بدء اللعبة. تحقق من اتصال Firebase.");
  }
});

// =====================================
// 13. إرسال إجابة تجريبية
// =====================================

document.getElementById("submitAnswerBtn").addEventListener("click", () => {

  const answer = document.getElementById("answerInput").value.trim();
  const message = document.getElementById("answerMessage");

  if (!answer) {
    message.textContent = "اكتب إجابتك أولاً.";
    return;
  }

  message.textContent =
    "تم استلام الإجابة التجريبية. التحقق الذكي سيضاف لاحقاً.";

  document.getElementById("submitAnswerBtn").disabled = true;
  document.getElementById("submitAnswerBtn").textContent =
    "تم إرسال الإجابة";
});
