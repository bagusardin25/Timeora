/**
 * Privacy Policy and Terms of Service for the open beta.
 *
 * Written to match what the code actually does (see SECURITY.md): what is
 * stored, which processors see it, how deletion works. Owner to-do before
 * general availability: have counsel review, add a contact email and the
 * governing-law clause, and update LEGAL_UPDATED whenever the content changes.
 */

import type { Locale } from "@/lib/i18n/types";

export const LEGAL_UPDATED = "2026-12-15";

export type LegalSection = { heading: string; paragraphs: string[]; bullets?: string[] };
export type LegalDocument = { title: string; intro: string; updatedLabel: string; sections: LegalSection[] };

const privacyEn: LegalDocument = {
  title: "Privacy Policy",
  updatedLabel: "Last updated",
  intro:
    "Timeora is an open-beta scheduling assistant. This policy explains what we store, why, who processes it for us, and how you can export or delete it.",
  sections: [
    {
      heading: "What we collect",
      paragraphs: ["We only collect what the app needs to work:"],
      bullets: [
        "Account: your email address, an optional display name, and your password, which our authentication provider stores as a salted hash.",
        "Calendar data you create: event titles, dates and times, durations, descriptions, participants, meeting links, categories, tags and reminders.",
        "Requests to the assistant: the text you type or dictate so it can be turned into an event or answer.",
        "Integration settings you add: webhook URLs, and participant email addresses if email notices are enabled.",
        "Security data: IP address and request metadata, used to rate-limit abuse and investigate incidents.",
      ],
    },
    {
      heading: "What stays on your device",
      paragraphs: [
        "Language, timezone, default duration, working hours, event templates and filter presets are currently stored in your browser, not on our servers. Clearing your browser data removes them.",
      ],
    },
    {
      heading: "How we use it",
      paragraphs: [
        "To run your calendar, understand natural-language requests, detect conflicts, suggest free time, send the notifications you turn on, and keep the service secure. We do not sell your data and do not use it for advertising.",
      ],
    },
    {
      heading: "AI processing",
      paragraphs: [
        "When you use the assistant, the text of that request, together with today's date and your timezone, is sent to a third-party AI provider (OpenAI or OpenRouter) to interpret it. Your other events are not included. These providers process the request under their own terms, which can include temporary logging. We are moving to providers that contractually do not train on or retain request data, and this section will name them when that is done. If the AI is unavailable, an offline parser on our servers is used instead.",
      ],
    },
    {
      heading: "Who processes data for us",
      paragraphs: ["We use these service providers to host and run Timeora:"],
      bullets: [
        "Supabase — database and authentication.",
        "Vercel — hosting for the web app.",
        "Railway — hosting for the API.",
        "OpenAI / OpenRouter — interpreting assistant requests.",
        "Resend — sending event emails, only when email notices are enabled.",
      ],
    },
    {
      heading: "Retention and deletion",
      paragraphs: [
        "We keep your data while your account exists. Deleted events stay restorable in your account until you delete the account. Deleting your account (Profile → Delete account) permanently removes your events, integrations, webhooks and logs from our database and then closes your login. Copies in our providers' encrypted backups expire on their own schedules.",
      ],
    },
    {
      heading: "Your choices and rights",
      paragraphs: [
        "You can export all events as an .ics file, edit or delete any event, change your password, sign out of every device, and delete your account at any time from the app. For any other request about your data, contact us through the repository linked in the footer.",
      ],
    },
    {
      heading: "Security",
      paragraphs: [
        "Data is encrypted in transit, database access is restricted to our API, third-party tokens you connect are stored encrypted, and abuse is rate-limited. No system is perfectly secure; please report vulnerabilities as described in our security policy.",
      ],
    },
    {
      heading: "Children",
      paragraphs: ["Timeora is not intended for children under 13, and we do not knowingly collect their data."],
    },
    {
      heading: "Changes",
      paragraphs: ["We will update this page and its date when our practices change. Significant changes will be announced in the app."],
    },
  ],
};

const privacyId: LegalDocument = {
  title: "Kebijakan Privasi",
  updatedLabel: "Terakhir diperbarui",
  intro:
    "Timeora adalah asisten penjadwalan dalam tahap beta terbuka. Kebijakan ini menjelaskan data apa yang kami simpan, untuk apa, siapa yang memprosesnya untuk kami, dan bagaimana Anda bisa mengekspor atau menghapusnya.",
  sections: [
    {
      heading: "Data yang kami kumpulkan",
      paragraphs: ["Kami hanya mengumpulkan yang dibutuhkan agar aplikasi berfungsi:"],
      bullets: [
        "Akun: alamat email, nama tampilan (opsional), dan kata sandi yang disimpan penyedia autentikasi kami dalam bentuk hash bergaram.",
        "Data kalender yang Anda buat: judul event, tanggal dan jam, durasi, deskripsi, peserta, link meeting, kategori, tag, dan pengingat.",
        "Permintaan ke asisten: teks yang Anda ketik atau ucapkan agar bisa diubah menjadi event atau jawaban.",
        "Pengaturan integrasi yang Anda tambahkan: URL webhook, dan alamat email peserta bila notifikasi email diaktifkan.",
        "Data keamanan: alamat IP dan metadata permintaan, untuk membatasi penyalahgunaan dan menyelidiki insiden.",
      ],
    },
    {
      heading: "Yang tetap di perangkat Anda",
      paragraphs: [
        "Bahasa, zona waktu, durasi default, jam kerja, template event, dan preset filter saat ini disimpan di browser Anda, bukan di server kami. Menghapus data browser akan menghapusnya.",
      ],
    },
    {
      heading: "Cara kami menggunakannya",
      paragraphs: [
        "Untuk menjalankan kalender Anda, memahami permintaan berbahasa natural, mendeteksi bentrok, menyarankan waktu kosong, mengirim notifikasi yang Anda aktifkan, dan menjaga keamanan layanan. Kami tidak menjual data Anda dan tidak memakainya untuk iklan.",
      ],
    },
    {
      heading: "Pemrosesan AI",
      paragraphs: [
        "Saat Anda memakai asisten, teks permintaan tersebut beserta tanggal hari ini dan zona waktu Anda dikirim ke penyedia AI pihak ketiga (OpenAI atau OpenRouter) untuk dipahami. Event Anda yang lain tidak ikut dikirim. Penyedia ini memproses permintaan berdasarkan ketentuan mereka sendiri, yang bisa mencakup pencatatan sementara. Kami sedang beralih ke penyedia yang secara kontrak tidak melatih model maupun menyimpan data permintaan, dan bagian ini akan menyebutkannya begitu selesai. Bila AI tidak tersedia, parser offline di server kami yang digunakan.",
      ],
    },
    {
      heading: "Pihak yang memproses data untuk kami",
      paragraphs: ["Kami memakai penyedia layanan berikut untuk menjalankan Timeora:"],
      bullets: [
        "Supabase — database dan autentikasi.",
        "Vercel — hosting aplikasi web.",
        "Railway — hosting API.",
        "OpenAI / OpenRouter — memahami permintaan ke asisten.",
        "Resend — mengirim email event, hanya bila notifikasi email diaktifkan.",
      ],
    },
    {
      heading: "Penyimpanan dan penghapusan",
      paragraphs: [
        "Kami menyimpan data Anda selama akun masih ada. Event yang dihapus tetap bisa dipulihkan di akun Anda sampai akun dihapus. Menghapus akun (Profil → Hapus akun) menghapus permanen event, integrasi, webhook, dan log Anda dari database kami, lalu menutup login Anda. Salinan di backup terenkripsi milik penyedia kami kedaluwarsa sesuai jadwal masing-masing.",
      ],
    },
    {
      heading: "Pilihan dan hak Anda",
      paragraphs: [
        "Anda bisa mengekspor semua event sebagai file .ics, mengubah atau menghapus event mana pun, mengganti kata sandi, keluar dari semua perangkat, dan menghapus akun kapan saja dari aplikasi. Untuk permintaan lain tentang data Anda, hubungi kami lewat repositori yang ditautkan di footer.",
      ],
    },
    {
      heading: "Keamanan",
      paragraphs: [
        "Data dienkripsi saat dikirim, akses database dibatasi hanya untuk API kami, token pihak ketiga yang Anda hubungkan disimpan terenkripsi, dan penyalahgunaan dibatasi lajunya. Tidak ada sistem yang sempurna; laporkan celah keamanan sesuai kebijakan keamanan kami.",
      ],
    },
    {
      heading: "Anak-anak",
      paragraphs: ["Timeora tidak ditujukan untuk anak di bawah 13 tahun, dan kami tidak dengan sengaja mengumpulkan data mereka."],
    },
    {
      heading: "Perubahan",
      paragraphs: ["Kami akan memperbarui halaman ini beserta tanggalnya bila praktik kami berubah. Perubahan penting akan diumumkan di aplikasi."],
    },
  ],
};

const termsEn: LegalDocument = {
  title: "Terms of Service",
  updatedLabel: "Last updated",
  intro: "These terms apply to your use of Timeora during the open beta. By creating an account you agree to them.",
  sections: [
    {
      heading: "The beta",
      paragraphs: [
        "Timeora is free during the beta and provided \"as is\". Features may change or be removed, and the service may be unavailable at times. Keep your own copy of anything important — you can export your calendar as .ics at any time.",
      ],
    },
    {
      heading: "Your account",
      paragraphs: [
        "Provide a valid email address, keep your password secret, and tell us promptly if you suspect someone else has access. You are responsible for activity under your account.",
      ],
    },
    {
      heading: "Your content",
      paragraphs: [
        "Your events and other content remain yours. You give us permission to store and process them only to provide the service to you, as described in the Privacy Policy.",
      ],
    },
    {
      heading: "AI suggestions",
      paragraphs: [
        "The assistant interprets natural language and can make mistakes with dates, times or people. Always check the confirmation before saving. Nothing is added or changed without your confirmation.",
      ],
    },
    {
      heading: "Acceptable use",
      paragraphs: ["Do not use Timeora to:"],
      bullets: [
        "send unsolicited email or notifications to people through event participants or webhooks;",
        "probe, overload or attack the service, or get around its rate limits or security;",
        "access other people's data or accounts;",
        "store unlawful content or content that infringes others' rights.",
      ],
    },
    {
      heading: "Suspension and deletion",
      paragraphs: [
        "You can delete your account at any time. We may suspend accounts that break these terms or put the service or other users at risk.",
      ],
    },
    {
      heading: "Liability",
      paragraphs: [
        "To the extent the law allows, we are not liable for missed appointments, lost data or indirect damages arising from the use of the beta.",
      ],
    },
    {
      heading: "Changes",
      paragraphs: ["We may update these terms; the date above will change and significant updates will be announced in the app."],
    },
  ],
};

const termsId: LegalDocument = {
  title: "Ketentuan Layanan",
  updatedLabel: "Terakhir diperbarui",
  intro: "Ketentuan ini berlaku untuk penggunaan Timeora selama beta terbuka. Dengan membuat akun, Anda menyetujuinya.",
  sections: [
    {
      heading: "Masa beta",
      paragraphs: [
        "Timeora gratis selama beta dan disediakan \"sebagaimana adanya\". Fitur bisa berubah atau dihapus, dan layanan sesekali bisa tidak tersedia. Simpan salinan sendiri untuk hal penting — Anda bisa mengekspor kalender sebagai .ics kapan saja.",
      ],
    },
    {
      heading: "Akun Anda",
      paragraphs: [
        "Gunakan alamat email yang valid, jaga kerahasiaan kata sandi, dan segera beri tahu kami bila Anda curiga orang lain punya akses. Anda bertanggung jawab atas aktivitas di akun Anda.",
      ],
    },
    {
      heading: "Konten Anda",
      paragraphs: [
        "Event dan konten Anda tetap milik Anda. Anda mengizinkan kami menyimpan dan memprosesnya hanya untuk menyediakan layanan bagi Anda, seperti dijelaskan di Kebijakan Privasi.",
      ],
    },
    {
      heading: "Saran AI",
      paragraphs: [
        "Asisten memahami bahasa natural dan bisa keliru soal tanggal, jam, atau orang. Selalu periksa konfirmasi sebelum menyimpan. Tidak ada yang ditambahkan atau diubah tanpa konfirmasi Anda.",
      ],
    },
    {
      heading: "Penggunaan yang diperbolehkan",
      paragraphs: ["Jangan gunakan Timeora untuk:"],
      bullets: [
        "mengirim email atau notifikasi yang tidak diminta ke orang lain lewat peserta event atau webhook;",
        "menyelidiki, membebani, atau menyerang layanan, atau mengakali batas laju maupun keamanannya;",
        "mengakses data atau akun orang lain;",
        "menyimpan konten yang melanggar hukum atau hak orang lain.",
      ],
    },
    {
      heading: "Penangguhan dan penghapusan",
      paragraphs: [
        "Anda bisa menghapus akun kapan saja. Kami dapat menangguhkan akun yang melanggar ketentuan ini atau membahayakan layanan maupun pengguna lain.",
      ],
    },
    {
      heading: "Tanggung jawab",
      paragraphs: [
        "Sejauh diizinkan hukum, kami tidak bertanggung jawab atas janji temu yang terlewat, data yang hilang, atau kerugian tidak langsung akibat penggunaan versi beta.",
      ],
    },
    {
      heading: "Perubahan",
      paragraphs: ["Kami dapat memperbarui ketentuan ini; tanggal di atas akan berubah dan pembaruan penting akan diumumkan di aplikasi."],
    },
  ],
};

export const LEGAL_DOCUMENTS: Record<"privacy" | "terms", Record<Locale, LegalDocument>> = {
  privacy: { en: privacyEn, id: privacyId },
  terms: { en: termsEn, id: termsId },
};
