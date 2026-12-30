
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
let selectedPlayerLimit = 2;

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

// =====================================
// 3. تسجيل اللاعب
// =====================================

async function initializePlayer() {
  try {
    await signInAnonymously(auth);
  } catch (error) {
    console.error("Authentication error:", error);
    alert("تعذّر الاتصال بـ Firebase. تحقق من الإنترنت.");
  }
}

onAuthStateChanged(auth, user => {
  if (user) {
    currentUser = user;
    firebaseReady = true;

    console.log("Firebase connected successfully");
    console.log("Player ID:", user.uid);
  } else {
    currentUser = null;
    firebaseReady = false;
  }
});

initializePlayer();

// =====================================
// 4. التنقل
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
// 5. اختيار وضع اللعب
// =====================================

const modeButtons = document.querySelectorAll(".mode-option");

modeButtons.forEach(button => {
  button.addEventListener("click", () => {
    modeButtons.forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");

    selectedMode = button.dataset.mode;
  });
});

// =====================================
// 6. اختيار عدد الجولات
// =====================================

const roundButtons = document.querySelectorAll(
  "#createPage .round-option"
);

roundButtons.forEach(button => {
  button.addEventListener("click", () => {
    roundButtons.forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");

    selectedRounds = Number(button.dataset.rounds);
  });
});

// =====================================
// 7. اختيار مدة الإجابة
// =====================================

const timeButtons = document.querySelectorAll(".time-option");

timeButtons.forEach(button => {
  button.addEventListener("click", () => {
    timeButtons.forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");

    selectedAnswerTime = Number(button.dataset.time);
  });
});

// =====================================
// 8. اختيار عدد اللاعبين
// =====================================

const playerCountButtons = document.querySelectorAll(
  ".player-count-option"
);

playerCountButtons.forEach(button => {
  button.addEventListener("click", () => {
    playerCountButtons.forEach(item =>
      item.classList.remove("selected")
    );

    button.classList.add("selected");
    selectedPlayerLimit = Number(button.dataset.players);
  });
});

// =====================================
// 9. رمز الغرفة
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
// 10. إدارة المقاعد
// =====================================

function getSeatsCount(seats) {
  return Object.keys(seats || {}).length;
}

function updatePlayerDisplay(room) {
  const seats = room.seats || {};
  const playersCount = getSeatsCount(seats);
  const maxPlayers = Number(room.maxPlayers || 2);

  const opponentStatus = document.getElementById("opponentStatus");
  const waitingNote = document.querySelector(".waiting-note");

  if (opponentStatus) {
    opponentStatus.textContent =
      `${playersCount} / ${maxPlayers} لاعبين`;
  }

  if (waitingNote && room.status === "waiting") {
    waitingNote.textContent =
      playersCount >= maxPlayers
        ? "الغرفة ممتلئة. يمكنك بدء المباراة."
        : `بانتظار اللاعبين... ${playersCount} من ${maxPlayers}`;
  }

  console.log("Players:", playersCount, "/", maxPlayers);
}

// =====================================
// 11. مراقبة الغرفة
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

    updatePlayerDisplay(room);

    selectedMode = room.mode || "classic";
    selectedRounds = room.rounds || 5;
    selectedAnswerTime = room.answerTime || 40;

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
      console.log("Mode name:", modeNames[selectedMode]);
      console.log("Rounds:", selectedRounds);
      console.log("Time:", selectedAnswerTime);
      console.log("Players:", getSeatsCount(room.seats));
    }
  }, error => {
    console.error("Room listener error:", error);
    alert("حدث خطأ أثناء متابعة الغرفة.");
  });
}

// =====================================
// 12. إنشاء غرفة
// =====================================

document.getElementById("confirmCreate").addEventListener(
  "click",
  async () => {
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
          maxPlayers: selectedPlayerLimit,

          seats: {
            "1": currentUser.uid
          },

          status: "waiting",
          createdAt: Date.now()
        };

        await set(roomRef, roomData);

        currentRoomCode = code;
        currentRoomRef = roomRef;
        currentRole = "host";

        created = true;
        break;
      }

      if (!created) {
        throw new Error("ROOM_CREATION_FAILED");
      }

      document.getElementById("generatedCode").textContent =
        currentRoomCode;

      gamePageOpened = false;

      listenToRoom();
      showPage("waitingPage");

      console.log("Room created:", currentRoomCode);

    } catch (error) {
      console.error("Create room error:", error);

      alert(
        "لم نتمكن من إنشاء الغرفة. تحقق من قواعد Firebase والاتصال."
      );
    } finally {
      createButton.disabled = false;
      createButton.textContent = "إنشاء الغرفة";
    }
  }
);

// =====================================
// 13. نسخ رمز الغرفة
// =====================================

document.getElementById("copyCodeBtn").addEventListener(
  "click",
  async () => {
    if (!currentRoomCode) return;

    try {
      await navigator.clipboard.writeText(currentRoomCode);

      document.getElementById("copyCodeBtn").textContent =
        "تم النسخ ✓";
    } catch {
      alert("تعذّر النسخ تلقائياً. انسخ الرمز يدوياً.");
    }
  }
);

// =====================================
// 14. الانضمام إلى غرفة
// =====================================

document.getElementById("joinBtn").addEventListener(
  "click",
  async () => {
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

      const maxPlayers = Number(room.maxPlayers || 2);

      if (getSeatsCount(room.seats) >= maxPlayers) {
        alert("الغرفة ممتلئة.");
        return;
      }

      let reservedSeat = null;

      // محاولة حجز مقعد متاح بطريقة ذرية

      for (let seatNumber = 2; seatNumber <= maxPlayers; seatNumber++) {
        const seatRef = ref(
          database,
          `rooms/${code}/seats/${seatNumber}`
        );

        const result = await runTransaction(
          seatRef,
          currentSeat => {
            if (currentSeat !== null) {
              return;
            }

            return currentUser.uid;
          },
          { applyLocally: false }
        );

        if (result.committed) {
          reservedSeat = seatNumber;
          break;
        }
      }

      if (reservedSeat === null) {
        const latestSnapshot = await get(roomRef);

        if (!latestSnapshot.exists()) {
          alert("الغرفة لم تعد موجودة.");
          return;
        }

        const latestRoom = latestSnapshot.val();

        if (latestRoom.status !== "waiting") {
          alert("المباراة بدأت بالفعل.");
        } else {
          alert("الغرفة ممتلئة، لا توجد أماكن متاحة.");
        }

        return;
      }

      // التحقق من أن المباراة لم تبدأ أثناء الحجز

      const finalSnapshot = await get(roomRef);

      if (!finalSnapshot.exists()) {
        alert("الغرفة لم تعد موجودة.");
        return;
      }

      if (finalSnapshot.val().status !== "waiting") {
        alert("المباراة بدأت بالفعل.");
        return;
      }

      currentRoomCode = code;
      currentRoomRef = roomRef;
      currentRole = "guest";

      document.getElementById("generatedCode").textContent = code;

      gamePageOpened = false;

      listenToRoom();
      showPage("waitingPage");

      console.log("Joined room:", code);
      console.log("Reserved seat:", reservedSeat);

    } catch (error) {
      console.error("Join room error:", error);

      alert(
        "تعذّر الانضمام إلى الغرفة. تحقق من الاتصال وقواعد Firebase."
      );
    } finally {
      joinButton.disabled = false;
      joinButton.textContent = "دخول الغرفة ←";
    }
  }
);

// =====================================
// 15. بدء المباراة
// =====================================

document.getElementById("startPreviewBtn").addEventListener(
  "click",
  async () => {
    if (!currentRoomRef || !currentRoomCode) {
      alert("لا توجد غرفة نشطة.");
      return;
    }

    if (currentRole !== "host") {
      alert("المضيف هو من يبدأ اللعبة.");
      return;
    }

    const startButton = document.getElementById("startPreviewBtn");
    startButton.disabled = true;

    try {
      const roomSnapshot = await get(currentRoomRef);

      if (!roomSnapshot.exists()) {
        alert("الغرفة غير موجودة.");
        return;
      }

      const room = roomSnapshot.val();
      const playersCount = getSeatsCount(room.seats);

      if (playersCount < 2) {
        alert("لا يمكن بدء المباراة قبل انضمام لاعب آخر.");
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

      console.log("Game started with", playersCount, "players.");

    } catch (error) {
      console.error("Start game error:", error);

      alert("تعذّر بدء اللعبة. تحقق من اتصال Firebase.");
    } finally {
      startButton.disabled = false;
    }
  }
);

// =====================================
// 16. إرسال إجابة تجريبية
// =====================================

document.getElementById("submitAnswerBtn").addEventListener(
  "click",
  () => {
    const answer = document.getElementById("answerInput").value.trim();
    const message = document.getElementById("answerMessage");

    if (!answer) {
      message.textContent = "اكتب إجابتك أولاً.";
      return;
    }

    message.textContent =
      "تم استلام الإجابة التجريبية. التحقق الذكي سيضاف لاحقاً.";

    const submitButton = document.getElementById("submitAnswerBtn");

    submitButton.disabled = true;
    submitButton.textContent = "تم إرسال الإجابة";
  }
);

console.log("Rarity Game initialized.");
