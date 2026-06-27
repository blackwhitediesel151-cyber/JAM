const dateText = document.getElementById("dateText");
const shortDateText = document.getElementById("shortDateText");
const clockText = document.getElementById("clockText");
const clockHours = document.getElementById("clockHours");
const clockMinutes = document.getElementById("clockMinutes");
const clockSeconds = document.getElementById("clockSeconds");
const currentPrayerText = document.getElementById("currentPrayer");
const nextPrayerText = document.getElementById("nextPrayer");
const countHours = document.getElementById("countHours");
const countMinutes = document.getElementById("countMinutes");
const countSeconds = document.getElementById("countSeconds");
const progressBar = document.getElementById("progressBar");
const progressPercent = document.getElementById("progressPercent");
const statusText = document.getElementById("statusText");
const locationLabel = document.getElementById("locationLabel");
const lastUpdated = document.getElementById("lastUpdated");

// Koordinat cadangan jika pengguna menolak izin lokasi.
const DEFAULT_LOCATION = {
  latitude: -6.966667,
  longitude: 110.416664,
  label: "Semarang, Indonesia"
};

// Nama sholat yang ditampilkan ke pengguna.
const PRAYER_LABELS = [
  { apiKey: "Fajr", label: "Subuh" },
  { apiKey: "Dhuhr", label: "Dzuhur" },
  { apiKey: "Asr", label: "Ashar" },
  { apiKey: "Maghrib", label: "Maghrib" },
  { apiKey: "Isha", label: "Isya" }
];

let prayerSchedule = [];
let refreshTimer = null;

// Mengubah angka menjadi dua digit agar cocok dengan format jam digital.
function pad(number) {
  return String(number).padStart(2, "0");
}

// Tanggal Indonesia otomatis, contoh:
// Jumat,
// 26 Juni 2026
function updateDate() {
  const now = new Date();
  const dayName = new Intl.DateTimeFormat("id-ID", { weekday: "long" }).format(now);
  const datePart = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(now);

  dateText.textContent = `${dayName},\n${datePart}`;
  shortDateText.textContent = datePart;
}

// Jam 24 jam yang diperbarui setiap detik.
function updateClock() {
  const now = new Date();
  const hours = pad(now.getHours());
  const minutes = pad(now.getMinutes());
  const seconds = pad(now.getSeconds());
  const time = `${hours}:${minutes}:${seconds}`;

  clockHours.textContent = hours;
  clockMinutes.textContent = minutes;
  clockSeconds.textContent = seconds;
  clockText.setAttribute("datetime", time);
  clockText.setAttribute("aria-label", time);
  lastUpdated.textContent = time;
}

// Mengambil posisi pengguna, lalu fallback ke Semarang jika izin ditolak.
function getUserLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      statusText.textContent = `Lokasi default: ${DEFAULT_LOCATION.label}`;
      locationLabel.textContent = DEFAULT_LOCATION.label;
      resolve(DEFAULT_LOCATION);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        statusText.textContent = "Lokasi terdeteksi";
        locationLabel.textContent = "Lokasi Anda";
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          label: "Lokasi Anda"
        });
      },
      () => {
        statusText.textContent = `Lokasi default: ${DEFAULT_LOCATION.label}`;
        locationLabel.textContent = DEFAULT_LOCATION.label;
        resolve(DEFAULT_LOCATION);
      },
      {
        enableHighAccuracy: true,
        timeout: 9000,
        maximumAge: 300000
      }
    );
  });
}

// Format tanggal untuk endpoint Aladhan: DD-MM-YYYY.
function getApiDate(date) {
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

// Menghapus zona waktu dari string Aladhan, misalnya "04:32 (WIB)" -> "04:32".
function cleanPrayerTime(time) {
  return time.split(" ")[0].trim();
}

// Mengubah "HH:mm" menjadi objek Date pada tanggal tertentu.
function createPrayerDate(baseDate, timeString) {
  const [hours, minutes] = cleanPrayerTime(timeString).split(":").map(Number);
  const prayerDate = new Date(baseDate);
  prayerDate.setHours(hours, minutes, 0, 0);
  return prayerDate;
}

// Fetch API ke Aladhan berdasarkan koordinat pengguna.
async function fetchPrayerTimes(location) {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const params = new URLSearchParams({
    latitude: location.latitude,
    longitude: location.longitude,
    method: 20
  });

  const todayUrl = `https://api.aladhan.com/v1/timings/${getApiDate(today)}?${params}`;
  const tomorrowUrl = `https://api.aladhan.com/v1/timings/${getApiDate(tomorrow)}?${params}`;

  const [todayResponse, tomorrowResponse] = await Promise.all([
    fetch(todayUrl),
    fetch(tomorrowUrl)
  ]);

  if (!todayResponse.ok || !tomorrowResponse.ok) {
    throw new Error("API Aladhan tidak merespons dengan benar.");
  }

  const todayData = await todayResponse.json();
  const tomorrowData = await tomorrowResponse.json();

  const todayTimings = todayData?.data?.timings;
  const tomorrowTimings = tomorrowData?.data?.timings;

  if (!todayTimings || !tomorrowTimings) {
    throw new Error("Data jadwal sholat tidak lengkap.");
  }

  const scheduleToday = PRAYER_LABELS.map((prayer) => ({
    label: prayer.label,
    date: createPrayerDate(today, todayTimings[prayer.apiKey])
  }));

  // Subuh besok dibutuhkan saat waktu sekarang sudah melewati Isya.
  const tomorrowSubuh = {
    label: "Subuh",
    date: createPrayerDate(tomorrow, tomorrowTimings.Fajr)
  };

  prayerSchedule = [...scheduleToday, tomorrowSubuh];
  statusText.textContent = "";
  updatePrayerState();
}

function showPrayerError() {
  currentPrayerText.textContent = "Jadwal sholat tidak tersedia";
  nextPrayerText.textContent = "Jadwal sholat tidak tersedia";
  countHours.textContent = "00";
  countMinutes.textContent = "00";
  countSeconds.textContent = "00";
  progressBar.style.width = "0%";
  progressPercent.textContent = "0%";
  statusText.textContent = "Jadwal sholat tidak tersedia";
}

// Menentukan sholat yang sedang berlangsung, sholat berikutnya, countdown, dan progress bar.
function updatePrayerState() {
  if (!prayerSchedule.length) {
    return;
  }

  const now = new Date();
  const nextIndex = prayerSchedule.findIndex((prayer) => prayer.date > now);
  const nextPrayer = prayerSchedule[nextIndex] || prayerSchedule[prayerSchedule.length - 1];
  const previousPrayer = prayerSchedule[nextIndex - 1] || {
    label: "Isya",
    date: new Date(prayerSchedule[0].date.getTime() - 9 * 60 * 60 * 1000)
  };

  const remainingMs = Math.max(nextPrayer.date - now, 0);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const totalRange = nextPrayer.date - previousPrayer.date;
  const elapsed = now - previousPrayer.date;
  const progress = totalRange > 0 ? Math.min(Math.max((elapsed / totalRange) * 100, 0), 100) : 0;

  currentPrayerText.textContent = previousPrayer.label;
  nextPrayerText.textContent = nextPrayer.label;
  countHours.textContent = pad(hours);
  countMinutes.textContent = pad(minutes);
  countSeconds.textContent = pad(seconds);
  progressBar.style.width = `${progress}%`;
  progressPercent.textContent = `${Math.round(progress)}%`;
}

async function initializePrayerTimes() {
  try {
    const location = await getUserLocation();
    await fetchPrayerTimes(location);
  } catch (error) {
    console.error(error);
    showPrayerError();
  }
}

// Satu interval utama agar jam, tanggal, countdown, dan progress selalu real-time.
function startRealtimeUpdates() {
  updateDate();
  updateClock();

  refreshTimer = setInterval(() => {
    updateDate();
    updateClock();
    updatePrayerState();
  }, 1000);
}

startRealtimeUpdates();
initializePrayerTimes();

// Refresh jadwal setiap enam jam untuk menjaga akurasi jika halaman dibiarkan terbuka.
setInterval(initializePrayerTimes, 6 * 60 * 60 * 1000);
