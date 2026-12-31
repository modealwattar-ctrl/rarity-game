import { GAME_CONFIG, firebaseConfig } from "./config.js";

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";

import {
  getAuth, signInAnonymously, onAuthStateChanged,
  signInWithEmailAndPassword, linkWithCredential,
  EmailAuthProvider, updateProfile, signOut, deleteUser,
  reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  getDatabase, ref, set, get, onValue, runTransaction, remove
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const database = getDatabase(firebaseApp);

let currentUser = null;
let firebaseReady = false;
let registrationInProgress = false;
let currentRoomCode = "";
let currentRoomRef = null;
let currentRole = null;
let currentSeatNumber = null;
let leavingRoom = false;
let stopRoomListener = null;
let gamePageOpened = false;
let gameStartedAt = null;
let playtimeSaving = false;

function isPermanentAccount() {
  return Boolean(currentUser && !currentUser.isAnonymous);
}

function startPlaytime() {
  if (!isPermanentAccount() || gameStartedAt !== null) return;
  gameStartedAt = Date.now();
  console.log("Playtime tracking started.");
}

async function savePlaytime() {
  if (!isPermanentAccount()) {
    gameStartedAt = null;
    return true;
  }

  if (gameStartedAt === null) return true;
  if (playtimeSaving) return false;

  playtimeSaving = true;
  const originalStartedAt = gameStartedAt;
  const elapsedSeconds = Math.floor((Date.now() - originalStartedAt) / 1000);
  gameStartedAt = null;

  if (elapsedSeconds <= 0) {
    playtimeSaving = false;
    return true;
  }

  try {
    const playtimeRef = ref(database, `profiles/${currentUser.uid}/playTimeSeconds`);
    const result = await runTransaction(
      playtimeRef,
      value => (Number(value) || 0) + elapsedSeconds,
      { applyLocally: false }
    );

    if (!result.committed) throw new Error("PLAYTIME_SAVE_NOT_COMMITTED");
    console.log("Playtime saved:", elapsedSeconds);
    return true;
  } catch (error) {
    console.error("Playtime save error:", error);
    if (isPermanentAccount()) {
      gameStartedAt = originalStartedAt;
    }
    return false;
  } finally {
    playtimeSaving = false;
  }
}

function pausePlaytime() {
  savePlaytime();
}

function resumePlaytimeIfPlaying() {
  if (!gamePageOpened) return;
  if (document.visibilityState !== "visible") return;
  startPlaytime();
}

window.addRarityPoints = async function(points) {
  if (!isPermanentAccount()) return false;

  const amount = Number(points);
  if (!Number.isFinite(amount) || amount < 0) return false;

  try {
    const rarityRef = ref(database, `profiles/${currentUser.uid}/totalRarity`);
    const result = await runTransaction(
      rarityRef,
      value => (Number(value) || 0) + amount,
      { applyLocally: false }
    );
    return result.committed;
  } catch (error) {
    console.error("Rarity save error:", error);
    return false;
  }
};

window.addEventListener("pagehide", () => {
  savePlaytime();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    pausePlaytime();
  } else {
    resumePlaytimeIfPlaying();
  }
});

const pages = document.querySelectorAll(".page");

function showPage(pageId) {
  pages.forEach(page => page.classList.remove("active"));
  const target = document.getElementById(pageId);
  if (target) {
    target.classList.add("active");
    window.scrollTo(0, 0);
  }
}

async function leaveGamePage(destination) {
  if (document.getElementById("gamePage")?.classList.contains("active")) {
    const saved = await savePlaytime();
    if (!saved) {
      alert("تعذّر حفظ وقت اللعب. تحقق من اتصال الإنترنت وحاول مجدداً.");
      return;
    }
    gamePageOpened = false;
  }
  showPage(destination);
}

document.querySelectorAll(".back-btn").forEach(button => {
  button.addEventListener("click", () => {
    const destination = button.dataset.page;
    if (destination) leaveGamePage(destination);
  });
});

document.getElementById("settingsBtn").addEventListener("click", () => {
  if (!currentUser) {
    showPage("authPage");
    return;
  }
  showPage("settingsPage");
});

document.getElementById("createBtn").addEventListener("click", () => {
  showPage("createPage");
});

function showAuthMessage(id,message) {
  const element = document.getElementById(id);
  if (element) element.textContent = message;
}

function clearAuthMessages() {
  showAuthMessage("authMessage", "");
  showAuthMessage("registerMessage", "");
}

function getAuthErrorMessage(error) {
  const messages = {
    "auth/invalid-email": "صيغة البريد الإلكتروني غير صحيحة.",
    "auth/user-not-found": "لا يوجد حساب بهذا البريد الإلكتروني.",
    "auth/wrong-password": "كلمة المرور غير صحيحة.",
    "auth/invalid-credential": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "auth/email-already-in-use": "هذا البريد مستخدم بالفعل. جرّب تسجيل الدخول.",
    "auth/weak-password": "كلمة المرور ضعيفة. استخدم 6 أحرف على الأقل.",
    "auth/network-request-failed": "تعذّر الاتصال بالإنترنت. حاول مجدداً.",
    "auth/too-many-requests": "محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.",
    "auth/operation-not-allowed": "تسجيل الدخول بهذه الطريقة غير مفعّل في Firebase.",
    "auth/credential-already-in-use": "هذا الحساب مرتبط بهوية لاعب أخرى. سجّل الدخول بالحساب مباشرة.",
    "auth/requires-recent-login": "يجب تسجيل الدخول مجدداً قبل تنفيذ هذا الإجراء.",
    "auth/user-mismatch": "بيانات تسجيل الدخول لا تطابق الحساب الحالي."
  };
  return messages[error.code] || error.message || "حدث خطأ. حاول مرة أخرى.";
}

function normalizeUsername(value) {
  return value.trim().toLowerCase();
}

function isValidUsername(username) {
  return /^[a-z0-9_]{3,20}$/.test(username);
}

async function reserveUsername(username, uid) {
  const usernameRef = ref(database, `usernames/${username}`);
  const result = await runTransaction(
    usernameRef,
    value => value === null ? uid : undefined,
    { applyLocally: false }
  );
  return result.committed;
}

async function releaseUsername(username, uid) {
  const usernameRef = ref(database, `usernames/${username}`);
  await runTransaction(
    usernameRef,
    value => value === uid ? null : undefined,
    { applyLocally: false }
  );
}

async function saveUserProfile(user, username, displayName) {
  await set(ref(database, `profiles/${user.uid}`), {
    username,
    displayName,
    avatarUrl: "",
    createdAt: Date.now(),
    totalRarity: 0,
    playTimeSeconds: 0
  });
}

function updateAccountButton() {
  const button = document.getElementById("accountActionBtn");
  if (!button) return;

  if (currentUser && !currentUser.isAnonymous) {
    button.textContent = "Sign Out";
    button.dataset.action = "logout";
  } else {
    button.textContent = "Sign Up";
    button.dataset.action = "signup";
  }
}

document.getElementById("accountActionBtn").addEventListener("click", async () => {
  const button = document.getElementById("accountActionBtn");

  if (!currentUser) {
    clearAuthMessages();
    showPage("authPage");
    return;
  }

  if (currentUser.isAnonymous) {
    document.getElementById("registerName").value = currentUser.displayName || "";
    clearAuthMessages();
    showPage("registerPage");
    return;
  }

  if (!confirm("هل أنت متأكد أنك تريد تسجيل الخروج؟")) return;

  button.disabled = true;
  button.textContent = "Signing Out...";

  try {
    await savePlaytime();

    if (stopRoomListener) {
      stopRoomListener();
      stopRoomListener = null;
    }

    await signOut(auth);
    currentRoomCode = "";
    currentRoomRef = null;
    currentRole = null;
    currentSeatNumber = null;
    leavingRoom = false;
    gameStartedAt = null;
    gamePageOpened = false;
  } catch (error) {
    console.error("Logout error:", error);
    alert(getAuthErrorMessage(error));
  } finally {
    button.disabled = false;
    updateAccountButton();
  }
});

onAuthStateChanged(auth, user => {
  currentUser = user;
  firebaseReady = true;
  updateAccountButton();

  if (registrationInProgress) return;

  if (user) {
    console.log("Firebase connected successfully:", user.uid);
    showPage("homePage");
  } else {
    showPage("authPage");
  }
});

document.getElementById("showRegisterBtn").addEventListener("click", () => {
  clearAuthMessages();
  showPage("registerPage");
});

document.getElementById("showLoginBtn").addEventListener("click", () => {
  clearAuthMessages();
  showPage("authPage");
});

document.getElementById("guestBtn").addEventListener("click", async () => {
  const button = document.getElementById("guestBtn");
  button.disabled = true;
  button.textContent = "جارٍ الدخول...";

  try {
    if (currentUser) {
      showPage("homePage");
      return;
    }
    await signInAnonymously(auth);
  } catch (error) {
    console.error("Guest login error:", error);
    showAuthMessage("authMessage", getAuthErrorMessage(error));
  } finally {
    button.disabled = false;
    button.textContent = "الدخول كضيف";
  }
});

document.getElementById("loginBtn").addEventListener("click", async () => {
  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value;
  const button = document.getElementById("loginBtn");

  clearAuthMessages();

  if (!email || !password) {
    showAuthMessage("authMessage", "أدخل البريد الإلكتروني وكلمة المرور.");
    return;
  }

  button.disabled = true;
  button.textContent = "جارٍ تسجيل الدخول...";

  try {
    await signInWithEmailAndPassword(auth, email, password);
    showPage("homePage");
  } catch (error) {
    console.error("Login error:", error);
    showAuthMessage("authMessage", getAuthErrorMessage(error));
  } finally {
    button.disabled = false;
    button.textContent = "تسجيل الدخول";
  }
});

document.getElementById("registerBtn").addEventListener("click", async () => {
  const name = document.getElementById("registerName").value.trim();
  const username = normalizeUsername(document.getElementById("registerUsername").value);
  const email = document.getElementById("registerEmail").value.trim().toLowerCase();
  const password = document.getElementById("registerPassword").value;
  const confirmPassword = document.getElementById("registerConfirmPassword").value;
  const button = document.getElementById("registerBtn");

  clearAuthMessages();

  if (!name || !username || !email || !password || !confirmPassword) {
    showAuthMessage("registerMessage", "يرجى تعبئة جميع الحقول.");
    return;
  }

  if (name.length < 2 || name.length > 20) {
    showAuthMessage("registerMessage", "اسم اللاعب يجب أن يتراوح بين حرفين و20 حرفاً.");
    return;
  }

  if (!isValidUsername(username)) {
    showAuthMessage("registerMessage", "اسم المستخدم يجب أن يتكون من 3 إلى 20 محرفاً، باستخدام a-z والأرقام والشرطة السفلية فقط.");
    return;
  }

  if (password.length < 6) {
    showAuthMessage("registerMessage", "كلمة المرور يجب أن تتكون من 6 أحرف على الأقل.");
    return;
  }

  if (password !== confirmPassword) {
    showAuthMessage("registerMessage", "كلمتا المرور غير متطابقتين.");
    return;
  }

  button.disabled = true;
  button.textContent = "جارٍ إنشاء الحساب...";
  registrationInProgress = true;

  let reserved = false;
  let linked = false;
  let registrationUid = null;

  try {
    if (!currentUser) await signInAnonymously(auth);

    const guestUser = auth.currentUser;
    if (!guestUser || !guestUser.isAnonymous) {
      throw new Error("يجب استخدام حساب ضيف جديد لترقية الحساب.");
    }

    registrationUid = guestUser.uid;
    reserved = await reserveUsername(username, registrationUid);

    if (!reserved) {
      showAuthMessage("registerMessage", "اسم المستخدم مستخدم بالفعل. اختر اسماً آخر.");
      return;
    }

    const credential = EmailAuthProvider.credential(email, password);
    const userCredential = await linkWithCredential(guestUser, credential);
    linked = true;
    currentUser = userCredential.user;

    await updateProfile(currentUser, { displayName: name });

    try {
      await saveUserProfile(currentUser, username, name);
    } catch (profileError) {
      console.error("Profile save error:", profileError);
      showAuthMessage("registerMessage", "تم إنشاء الحساب وربط البريد بنجاح، لكن تعذّر حفظ الملف الشخصي. تحقق من قواعد Firebase والاتصال.");
      showPage("registerPage");
      return;
    }

    updateAccountButton();
    showPage("homePage");
    alert("تم إنشاء حسابك بنجاح!");
  } catch (error) {
    console.error("Register error:", error);

    if (reserved && !linked && registrationUid) {
      try {
        await releaseUsername(username, registrationUid);
      } catch (releaseError) {
        console.error("Username release error:", releaseError);
      }
    }

    showAuthMessage("registerMessage", getAuthErrorMessage(error));
  } finally {
    registrationInProgress = false;
    button.disabled = false;
    button.textContent = "إنشاء الحساب";

    if (auth.currentUser) {
      currentUser = auth.currentUser;
      updateAccountButton();
    }
  }
});

document.getElementById("deleteAccountBtn").addEventListener("click", async () => {
  if (!currentUser) {
    alert("لم يتم العثور على حسابك.");
    return;
  }

  if (!confirm("تحذير: هل أنت متأكد أنك تريد حذف حسابك نهائياً؟")) return;
  if (!confirm("تأكيد أخير: هذا الإجراء نهائي. هل تريد المتابعة؟")) return;

  const button = document.getElementById("deleteAccountBtn");
  button.disabled = true;
  button.textContent = "جارٍ حذف الحساب...";

  try {
    if (!currentUser.isAnonymous) {
      const password = prompt("أدخل كلمة المرور لتأكيد الحذف:");
      if (password === null || !password) {
        alert("تم إلغاء عملية الحذف.");
        return;
      }

      const credential = EmailAuthProvider.credential(currentUser.email, password);
      await reauthenticateWithCredential(currentUser, credential);
    }

    await savePlaytime();

    if (stopRoomListener) {
      stopRoomListener();
      stopRoomListener = null;
    }

    await deleteUser(currentUser);

    currentRoomCode = "";
    currentRoomRef = null;
    currentRole = null;
    currentSeatNumber = null;
    leavingRoom = false;
    gameStartedAt = null;
    gamePageOpened = false;
    alert("تم حذف الحساب بنجاح.");
  } catch (error) {
    console.error("Delete account error:", error);
    alert("تعذّر حذف الحساب.\n\n" + getAuthErrorMessage(error));
  } finally {
    button.disabled = false;
    button.textContent = "حذف الحساب نهائياً";
  }
});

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

document.querySelectorAll(".mode-option").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".mode-option").forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");
    selectedMode = button.dataset.mode;
  });
});

document.querySelectorAll("#createPage .round-option").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("#createPage .round-option").forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");
    selectedRounds = Number(button.dataset.rounds);
  });
});

document.querySelectorAll(".time-option").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".time-option").forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");
    selectedAnswerTime = Number(button.dataset.time);
  });
});

document.querySelectorAll(".player-count-option").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".player-count-option").forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");
    selectedPlayerLimit = Number(button.dataset.players);
  });
});

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < GAME_CONFIG.roomCodeLength; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function getSeatsCount(seats) {
  return Object.keys(seats || {}).length;
}

function updatePlayerDisplay(room) {
  const count = getSeatsCount(room.seats);
  const maxPlayers = Number(room.maxPlayers || 2);
  const status = document.getElementById("opponentStatus");
  const note = document.querySelector(".waiting-note");

  if (status) status.textContent = `${count} / ${maxPlayers} لاعبين`;

  if (note && room.status === "waiting") {
    note.textContent = count >= maxPlayers
      ? "الغرفة ممتلئة. يمكنك بدء المباراة."
      : `بانتظار اللاعبين... ${count} من ${maxPlayers}`;
  }
}

function listenToRoom() {
  if (stopRoomListener) {
    stopRoomListener();
    stopRoomListener = null;
  }

  if (!currentRoomRef) return;

  stopRoomListener = onValue(currentRoomRef, snapshot => {
    const room = snapshot.val();

    if (leavingRoom) return;

    if (!room) {
      savePlaytime();
      gamePageOpened = false;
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
      startPlaytime();

      document.getElementById("roundNumber").textContent = "1";
      const timer = document.getElementById("timerValue");
      if (timer) timer.textContent = selectedAnswerTime;

      showPage("gamePage");

      console.log("Game started:", modeNames[selectedMode], selectedRounds, selectedAnswerTime);
    }
  }, error => {
    console.error("Room listener error:", error);
    alert("حدث خطأ أثناء متابعة الغرفة.");
  });
}

document.getElementById("confirmCreate").addEventListener("click", async () => {
  if (!firebaseReady || !currentUser) {
    alert("انتظر قليلاً حتى يتم الاتصال بالخادم.");
    return;
  }

  const button = document.getElementById("confirmCreate");
  button.disabled = true;
  button.textContent = "جارٍ إنشاء الغرفة...";

  try {
    let created = false;

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateRoomCode();
      const roomRef = ref(database, `rooms/${code}`);
      const existing = await get(roomRef);
      if (existing.exists()) continue;

      await set(roomRef, {
        hostUid: currentUser.uid,
        rounds: selectedRounds,
        mode: selectedMode,
        answerTime: selectedAnswerTime,
        maxPlayers: selectedPlayerLimit,
        seats: { "1": currentUser.uid },
        status: "waiting",
        createdAt: Date.now()
      });

      currentRoomCode = code;
      currentRoomRef = roomRef;
      currentRole = "host";
      currentSeatNumber = 1;
      leavingRoom = false;
      created = true;
      break;
    }

    if (!created) throw new Error("ROOM_CREATION_FAILED");

    document.getElementById("generatedCode").textContent = currentRoomCode;
    gamePageOpened = false;
    gameStartedAt = null;
    listenToRoom();
    showPage("waitingPage");
  } catch (error) {
    console.error("Create room error:", error);
    alert("لم نتمكن من إنشاء الغرفة. تحقق من قواعد Firebase والاتصال.");
  } finally {
    button.disabled = false;
    button.textContent = "إنشاء الغرفة";
  }
});

document.getElementById("copyCodeBtn").addEventListener("click", async () => {
  if (!currentRoomCode) return;

  try {
    await navigator.clipboard.writeText(currentRoomCode);
    document.getElementById("copyCodeBtn").textContent = "تم النسخ ✓";
  } catch {
    alert("تعذّر النسخ تلقائياً. انسخ الرمز يدوياً.");
  }
});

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

  const button = document.getElementById("joinBtn");
  button.disabled = true;
  button.textContent = "جارٍ الانضمام...";

  try {
    const roomRef = ref(database, `rooms/${code}`);
    const snapshot = await get(roomRef);

    if (!snapshot.exists()) {
      alert("هذه الغرفة غير موجودة.");
      return;
    }

    const room = snapshot.val();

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

    for (let seatNumber = 2; seatNumber <= maxPlayers; seatNumber++) {
      const seatRef = ref(database, `rooms/${code}/seats/${seatNumber}`);
      const result = await runTransaction(
        seatRef,
        value => value === null ? currentUser.uid : undefined,
        { applyLocally: false }
      );

      if (result.committed) {
        reservedSeat = seatNumber;
        break;
      }
    }

    if (reservedSeat === null) {
      alert("الغرفة ممتلئة، لا توجد أماكن متاحة.");
      return;
    }

    const finalSnapshot = await get(roomRef);
    if (!finalSnapshot.exists() || finalSnapshot.val().status !== "waiting") {
      if (reservedSeat !== null) {
        try {
          await remove(ref(database, `rooms/${code}/seats/${reservedSeat}`));
        } catch (releaseError) {
          console.error("Reserved seat release error:", releaseError);
        }
      }
      alert("المباراة بدأت بالفعل أو لم تعد الغرفة موجودة.");
      return;
    }

    currentRoomCode = code;
    currentRoomRef = roomRef;
    currentRole = "guest";
    currentSeatNumber = reservedSeat;
    leavingRoom = false;
    document.getElementById("generatedCode").textContent = code;

    gamePageOpened = false;
    gameStartedAt = null;
    listenToRoom();
    showPage("waitingPage");
  } catch (error) {
    console.error("Join room error:", error);
    alert("تعذّر الانضمام إلى الغرفة. تحقق من الاتصال وقواعد Firebase.");
  } finally {
    button.disabled = false;
    button.textContent = "دخول الغرفة ←";
  }
});

document.getElementById("startPreviewBtn").addEventListener("click", async () => {
  if (!currentRoomRef || !currentRoomCode) {
    alert("لا توجد غرفة نشطة.");
    return;
  }

  if (currentRole !== "host") {
    alert("المضيف هو من يبدأ اللعبة.");
    return;
  }

  const button = document.getElementById("startPreviewBtn");
  button.disabled = true;

  try {
    const snapshot = await get(currentRoomRef);
    if (!snapshot.exists()) {
      alert("الغرفة غير موجودة.");
      return;
    }

    const room = snapshot.val();
    const count = getSeatsCount(room.seats);

    if (count < 2) {
      alert("لا يمكن بدء المباراة قبل انضمام لاعب آخر.");
      return;
    }

    if (room.status !== "waiting") {
      alert("اللعبة بدأت بالفعل.");
      return;
    }

    await set(ref(database, `rooms/${currentRoomCode}/status`), "playing");
  } catch (error) {
    console.error("Start game error:", error);
    alert("تعذّر بدء اللعبة. تحقق من اتصال Firebase.");
  } finally {
    button.disabled = false;
  }
});

document.getElementById("submitAnswerBtn").addEventListener("click", () => {
  const answer = document.getElementById("answerInput").value.trim();
  const message = document.getElementById("answerMessage");

  if (!answer) {
    message.textContent = "اكتب إجابتك أولاً.";
    return;
  }

  message.textContent = "تم استلام الإجابة التجريبية. التحقق الذكي سيضاف لاحقاً.";

  const button = document.getElementById("submitAnswerBtn");
  button.disabled = true;
  button.textContent = "تم إرسال الإجابة";
});

async function leaveCurrentRoom(isGameExit = false) {
  if (leavingRoom) return;

  if (!currentRoomCode || !currentRoomRef || !currentRole) {
    alert("لا توجد غرفة نشطة للخروج منها.");
    return;
  }

  const isHost = currentRole === "host";
  const message = isHost
    ? (isGameExit
        ? "تحذير: خروجك سيُنهي المباراة ويحذف الغرفة ويُخرج جميع اللاعبين. هل تريد المتابعة؟"
        : "هل أنت متأكد؟ سيؤدي خروجك إلى حذف الغرفة وإخراج جميع اللاعبين.")
    : (isGameExit
        ? "هل تريد مغادرة المباراة؟ سيتم تحرير مقعدك فقط."
        : "هل تريد مغادرة الغرفة؟ سيتم تحرير مقعدك فقط.");

  if (!confirm(message)) return;

  leavingRoom = true;

  try {
    // لا نغادر المباراة قبل التأكد من حفظ وقت اللعب للحسابات الدائمة.
    if (isGameExit) {
      const saved = await savePlaytime();
      if (!saved) {
        throw new Error("PLAYTIME_SAVE_FAILED");
      }
    }

    if (isHost) {
      await remove(currentRoomRef);
    } else {
      if (!Number.isInteger(Number(currentSeatNumber)) ||
          Number(currentSeatNumber) < 2 ||
          Number(currentSeatNumber) > 10) {
        throw new Error("INVALID_SEAT_NUMBER");
      }

      await remove(ref(
        database,
        `rooms/${currentRoomCode}/seats/${currentSeatNumber}`
      ));
    }

    if (stopRoomListener) {
      stopRoomListener();
      stopRoomListener = null;
    }

    currentRoomCode = "";
    currentRoomRef = null;
    currentRole = null;
    currentSeatNumber = null;
    gamePageOpened = false;
    gameStartedAt = null;
    leavingRoom = false;

    const answerInput = document.getElementById("answerInput");
    const answerMessage = document.getElementById("answerMessage");
    const submitButton = document.getElementById("submitAnswerBtn");
    if (answerInput) answerInput.value = "";
    if (answerMessage) answerMessage.textContent = "";
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "إرسال الإجابة";
    }

    showPage("homePage");
  } catch (error) {
    console.error("Leave room error:", error);
    leavingRoom = false;

    if (error.message === "PLAYTIME_SAVE_FAILED") {
      alert("تعذّر حفظ وقت اللعب، لذلك لم يتم إخراجك من المباراة. تحقق من الإنترنت وحاول مجدداً.");
    } else if (error.message === "INVALID_SEAT_NUMBER") {
      alert("تعذّر تحديد مقعدك في الغرفة. لم يتم تنفيذ الخروج.");
    } else {
      alert("تعذّر الخروج من الغرفة. لم يتم تغيير بياناتك. تحقق من الاتصال وقواعد Firebase ثم حاول مجدداً.");
    }
  }
}

console.log("Rarity Game initialized.");
document.getElementById("exitRoomBtn")?.addEventListener("click", () => {
  leaveCurrentRoom(false);
});

document.getElementById("exitGameBtn")?.addEventListener("click", () => {
  leaveCurrentRoom(true);
});