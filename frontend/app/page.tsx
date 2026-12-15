"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Sparkles,
  Shield,
  Zap,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Brain,
  MessageCircleQuestion,
  ChevronDown,
  Globe,
  Bot,
  Loader2,
  AlertTriangle,
  Edit3,
  Clock
} from "lucide-react";
import { motion, AnimatePresence, useScroll, useTransform } from "framer-motion";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { useI18n } from "@/components/i18n-provider";

function GithubIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
    </svg>
  );
}

const FAQS = [
  {
    questionEn: "How does the AI scheduling work?",
    answerEn: "Our natural language processing engine parses your input (e.g., 'Lunch tomorrow at 12pm') and automatically extracts the date, time, and intent to create a calendar event.",
    questionId: "Bagaimana cara kerja penjadwalan AI?",
    answerId: "Mesin pemrosesan bahasa alami kami mem-parsing input Anda (misal, 'Makan siang besok jam 12') dan otomatis mengekstrak tanggal, waktu, serta niat untuk membuat event kalender."
  },
  {
    questionEn: "Does Timeora detect scheduling conflicts?",
    answerEn: "Yes! Timeora cross-references your existing calendar and alerts you immediately if there's a double booking, suggesting the next available slot.",
    questionId: "Apakah Timeora mendeteksi jadwal bentrok?",
    answerId: "Tentu! Timeora memeriksa silang kalender Anda dan langsung memberi peringatan jika ada jadwal ganda, serta menyarankan slot berikutnya yang kosong."
  },
  {
    questionEn: "Can I use Timeora in Indonesian?",
    answerEn: "Absolutely. Our AI is trained to understand both English and Indonesian seamlessly, so you can type just like you'd chat with a colleague.",
    questionId: "Bisa pakai bahasa Indonesia?",
    answerId: "Pasti. AI kami dilatih untuk memahami bahasa Inggris dan Indonesia dengan mulus, sehingga Anda bisa mengetik layaknya sedang chat dengan rekan kerja."
  },
  {
    questionEn: "Is Timeora free to use?",
    answerEn: "Currently, Timeora is in beta and completely free for early adopters. We plan to introduce premium team features in the future.",
    questionId: "Apakah Timeora gratis digunakan?",
    answerId: "Saat ini, Timeora berstatus beta dan gratis sepenuhnya untuk pengguna awal. Kami berencana merilis fitur tim premium di masa mendatang."
  },
  {
    questionEn: "Does it support rescheduling and canceling?",
    answerEn: "Yes. Just type natural commands like 'Reschedule my meeting with Ari to Friday' or 'Cancel the 10am standup' and Timeora handles it with conflict checking.",
    questionId: "Bisa reschedule dan cancel lewat AI?",
    answerId: "Bisa. Ketik perintah natural seperti 'Pindahkan meeting dengan Ari ke Jumat' atau 'Batalkan standup jam 10' — Timeora akan memproses dengan pengecekan bentrok."
  },
  {
    questionEn: "How is Timeora different from Calendly or Reclaim?",
    answerEn: "Timeora focuses on natural language in two languages + a fully interactive drag & resize calendar with instant smart alternatives — not just booking links or pure auto-blocking.",
    questionId: "Apa bedanya dengan Calendly atau Reclaim?",
    answerId: "Timeora fokus pada bahasa natural dua bahasa + kalender interaktif drag & resize dengan saran alternatif pintar — bukan hanya link booking atau auto-blocking penuh."
  }
];

const content = {
  en: {
    signIn: "Sign In",
    getStarted: "Get Started",
    heroBadge: "Bilingual AI Scheduler • EN + ID",
    heroTitlePrefix: "Natural language scheduling in ",
    heroTitleHighlight: "English & Indonesian",
    heroDescStart: "Just type — ",
    heroDescCode: '"Meeting dengan tim besok jam 10 pagi"',
    heroDescEnd: " — Timeora understands both languages perfectly, detects conflicts instantly, and suggests better times.",
    heroCtaFree: "Start Scheduling Free",
    heroCtaGithub: "View on GitHub",
    socialProof: "Built in the open, checked on every deploy",
    proofSub: "Timeora is in open beta. There are no customer logos to show yet — so here is what can actually be verified.",
    proofItems: [
      { metric: "65/65", label: "Live TestSprite checks passing", detail: "25 backend · 40 frontend, run against the deployed app" },
      { metric: "EN + ID", label: "Parsed natively, both languages", detail: "No translation layer between you and the parser" },
      { metric: "Public", label: "Every line of the repo", detail: "Read the code, the tests, and the failure artifacts" },
    ],
    proofCta: "Read the test evidence",
    demoEyebrow: "LIVE INTERACTIVE DEMO",
    demoTitleStart: "Try it right now — ",
    demoTitleHighlight: "English or Indonesian",
    demoSub: "Type naturally in either language. Watch the AI parse, detect conflicts, and preview on the calendar.",
    demoModeCreate: "Create Event",
    demoModeReschedule: "Reschedule",
    demoModeHint: "Try both modes",
    demoParsedResult: "Parsed Result",
    demoApplied: "Alternative applied",
    demoFieldTitle: "Title",
    demoFieldDay: "Day",
    demoFieldTime: "Time",
    demoFieldDuration: "Duration",
    demoFieldIntent: "Intent",
    demoFieldLanguage: "Language",
    demoAlternatives: "Smart alternatives — click to apply",
    demoAlternativesNote: "These are conflict-free suggestions based on your schedule.",
    demoDifferentiator: "UNIQUE DIFFERENTIATOR",
    demoStep: "Step",
    featuresSectionTitleStart: "Everything you need to ",
    featuresSectionTitleHighlight: "own your time",
    featuresSectionSub: "Three powerful features seamlessly integrated into one premium experience.",
    bilingualAdvantageTitle: "Built for Indonesia & the world",
    bilingualAdvantageDesc: "Built from day one to understand natural Indonesian and English. Switch languages instantly. No translation needed.",
    features: [
      {
        title: "Bilingual AI Parser",
        desc: "Type naturally in English or Indonesian. Our AI instantly understands context, parses dates, and sets up participants without forms."
      },
      {
        title: "Assistant Actions & ICS",
        desc: "More than a calendar. Execute assistant actions in real-time, handle ICS import/exports seamlessly, and track smart analytics."
      },
      {
        title: "Smart Conflict Resolution",
        desc: "Automatically catches double bookings and suggests instant alternative slots. Verified and tested via the TestSprite loop."
      }
    ],
    howItWorksTitle: "How it works",
    howItWorksSub: "Three steps. Zero friction. Pure productivity.",
    steps: [
      { title: "Type in natural language", desc: 'Open the Command Bar (⌘K / Ctrl+K) and type something like "Lunch meeting with Ari next Tuesday at noon for 1 hour" or in Indonesian.' },
      { title: "AI parses & checks conflicts", desc: "Our AI extracts the structured event data and checks against your existing schedule in real-time — in either language." },
      { title: "Confirm & done", desc: "Review the pre-filled event form, tweak if needed, hit save. Your event appears on the calendar instantly." }
    ],
    faqTitle: "Frequently Asked Questions",
    faqSub: "Everything you need to know about Timeora.",
    ctaTitle: "Ready to reclaim your time?",
    ctaSub: "Join Timeora and start scheduling smarter — powered by AI, designed for modern professionals who speak English or Indonesian.",
    ctaButton: "Get Started for Free",
    signInPrompt: "Already have an account? Sign in →",
    footerBuiltFor: "Built for TestSprite Hackathon S3",
    footerPrivacy: "Privacy",
    footerTerms: "Terms",
    integrationsTitle: "Fits the calendar you already keep",
    integrationsSub: "Take your schedule with you — and know exactly what is connected.",
    integrationLive: "Subscribe link or .ics",
    integrationSoon: "Coming soon",
    integrationsNote: "Today, Google, Apple and Outlook Calendar work through standard .ics import and export. Automatic two-way sync and the other apps are on our roadmap, and this page will say so the day they ship.",
    trustTitle: "What you get today",
    trustItems: [
      "Free during beta",
      "No credit card required",
      "Import and export .ics anytime",
      "Delete your account and all data anytime",
      "AI requests are processed only to schedule for you — see our Privacy Policy"
    ],
    problemSolutionTitle: "Traditional scheduling is broken",
    problemSubtitle: "The old way",
    problemItems: [
      { icon: Calendar, title: "Tedious forms", desc: "Clicking through date pickers and dropdowns for every single event." },
      { icon: Globe, title: "Language barrier", desc: "Most tools only feel natural in English. Indonesian feels awkward." },
      { icon: AlertTriangle, title: "Hidden conflicts", desc: "You only find out about double bookings at the worst possible moment." },
      { icon: Clock, title: "Manual rescheduling", desc: "Long email threads just to move one meeting." }
    ],
    solutionSubtitle: "The Timeora way",
    solutionItems: [
      { icon: Zap, title: "Natural language", desc: "Type \"Rapat tim besok jam 10\" or in English. Done." },
      { icon: Brain, title: "Bilingual AI", desc: "Understands context perfectly in both languages with no translation." },
      { icon: Shield, title: "Smart conflict detection", desc: "Spots problems instantly and suggests better time slots." },
      { icon: Edit3, title: "Drag, resize & reschedule", desc: "Fully interactive calendar + change plans with a single sentence." }
    ]
  },
  id: {
    signIn: "Masuk",
    getStarted: "Mulai",
    heroBadge: "Scheduler AI Dwibahasa • EN + ID",
    heroTitlePrefix: "Jadwalkan dengan bahasa natural dalam ",
    heroTitleHighlight: "Bahasa Inggris & Indonesia",
    heroDescStart: "Ketik saja — ",
    heroDescCode: '"Meeting dengan tim besok jam 10 pagi"',
    heroDescEnd: " — Timeora memahami kedua bahasa dengan sempurna, langsung mendeteksi bentrok, dan menyarankan waktu yang lebih baik.",
    heroCtaFree: "Jadwalkan Gratis",
    heroCtaGithub: "Lihat di GitHub",
    socialProof: "Dibangun terbuka, diperiksa di setiap deploy",
    proofSub: "Timeora masih beta terbuka. Belum ada logo pelanggan untuk dipamerkan — jadi ini yang benar-benar bisa Anda verifikasi.",
    proofItems: [
      { metric: "65/65", label: "Pemeriksaan TestSprite lulus", detail: "25 backend · 40 frontend, dijalankan ke aplikasi live" },
      { metric: "EN + ID", label: "Dua bahasa, diproses langsung", detail: "Tanpa lapisan terjemahan sebelum masuk parser" },
      { metric: "Publik", label: "Seluruh isi repositori", detail: "Baca kode, test, dan artefak kegagalannya" },
    ],
    proofCta: "Lihat bukti pengujian",
    demoEyebrow: "DEMO INTERAKTIF LANGSUNG",
    demoTitleStart: "Coba sekarang juga — ",
    demoTitleHighlight: "Inggris atau Indonesia",
    demoSub: "Ketik dengan bahasa natural mana pun. Lihat AI mem-parsing, mendeteksi bentrok, dan menampilkan pratinjau di kalender.",
    demoModeCreate: "Buat Event",
    demoModeReschedule: "Jadwal Ulang",
    demoModeHint: "Coba kedua mode",
    demoParsedResult: "Hasil Parsing",
    demoApplied: "Alternatif diterapkan",
    demoFieldTitle: "Judul",
    demoFieldDay: "Hari",
    demoFieldTime: "Waktu",
    demoFieldDuration: "Durasi",
    demoFieldIntent: "Maksud",
    demoFieldLanguage: "Bahasa",
    demoAlternatives: "Alternatif pintar — klik untuk menerapkan",
    demoAlternativesNote: "Ini saran bebas bentrok berdasarkan jadwal Anda.",
    demoDifferentiator: "PEMBEDA UTAMA",
    demoStep: "Langkah",
    featuresSectionTitleStart: "Semua yang Anda butuhkan untuk ",
    featuresSectionTitleHighlight: "menguasai waktu",
    featuresSectionSub: "Tiga fitur tangguh yang terintegrasi mulus dalam satu pengalaman premium.",
    bilingualAdvantageTitle: "Dibuat untuk Indonesia & dunia",
    bilingualAdvantageDesc: "Dibangun sejak awal untuk memahami bahasa Indonesia dan Inggris secara natural. Ganti bahasa kapan saja. Tanpa perlu terjemahan.",
    features: [
      {
        title: "Parser AI Dwibahasa",
        desc: "Ketik secara natural dalam bahasa Inggris atau Indonesia. AI kami langsung memahami konteks, parsing tanggal, dan mengatur peserta tanpa form."
      },
      {
        title: "Asisten Aksi & ICS",
        desc: "Lebih dari sekadar kalender. Eksekusi aksi asisten secara real-time, tangani ekspor/impor ICS dengan mulus, dan pantau analitik pintar."
      },
      {
        title: "Resolusi Bentrok Pintar",
        desc: "Otomatis mendeteksi jadwal ganda dan menyarankan slot alternatif seketika. Terverifikasi dan diuji melalui sistem TestSprite."
      }
    ],
    howItWorksTitle: "Cara kerjanya",
    howItWorksSub: "Tiga langkah. Tanpa hambatan. Murni produktivitas.",
    steps: [
      { title: "Ketik dengan bahasa natural", desc: 'Buka Command Bar (⌘K / Ctrl+K) dan ketik sesuatu seperti "Meeting makan siang dengan Ari Selasa depan siang selama 1 jam" atau dalam bahasa Inggris.' },
      { title: "AI mem-parsing & cek bentrok", desc: "AI kami mengekstrak data event terstruktur dan memeriksa jadwal Anda secara real-time — dalam bahasa apa pun." },
      { title: "Konfirmasi & selesai", desc: "Tinjau form event yang terisi otomatis, sesuaikan jika perlu, lalu simpan. Event langsung muncul di kalender." }
    ],
    faqTitle: "Pertanyaan Seputar Timeora",
    faqSub: "Semua yang perlu Anda ketahui tentang Timeora.",
    ctaTitle: "Siap merebut kembali waktu Anda?",
    ctaSub: "Bergabung dengan Timeora dan jadwalkan lebih cerdas — ditenagai AI, dirancang untuk profesional modern yang berbicara Inggris atau Indonesia.",
    ctaButton: "Mulai Secara Gratis",
    signInPrompt: "Sudah punya akun? Masuk →",
    footerBuiltFor: "Dibuat untuk TestSprite Hackathon S3",
    footerPrivacy: "Privasi",
    footerTerms: "Ketentuan",
    integrationsTitle: "Menyatu dengan kalender yang sudah Anda pakai",
    integrationsSub: "Bawa jadwal Anda ke mana pun — dan tahu persis apa yang sudah terhubung.",
    integrationLive: "Link langganan atau .ics",
    integrationSoon: "Segera hadir",
    integrationsNote: "Saat ini Google, Apple, dan Outlook Calendar bisa dipakai lewat impor dan ekspor .ics standar. Sinkronisasi dua arah otomatis dan aplikasi lainnya ada di roadmap kami, dan halaman ini akan memberi tahu begitu tersedia.",
    trustTitle: "Yang Anda dapat hari ini",
    trustItems: [
      "Gratis selama beta",
      "Tanpa kartu kredit",
      "Impor dan ekspor .ics kapan saja",
      "Hapus akun beserta semua data kapan saja",
      "Permintaan AI hanya diproses untuk menjadwalkan — lihat Kebijakan Privasi"
    ],
    problemSolutionTitle: "Penjadwalan tradisional itu menyiksa",
    problemSubtitle: "Cara lama",
    problemItems: [
      { icon: Calendar, title: "Formulir yang membosankan", desc: "Harus klik-klik date picker dan dropdown untuk setiap event." },
      { icon: Globe, title: "Hambatan bahasa", desc: "Kebanyakan tools hanya bagus di English. Bahasa Indonesia terasa canggung." },
      { icon: AlertTriangle, title: "Konflik tersembunyi", desc: "Baru tahu bentrok di saat-saat paling tidak tepat." },
      { icon: Clock, title: "Reschedule manual", desc: "Thread email panjang hanya untuk memindah satu meeting." }
    ],
    solutionSubtitle: "Cara Timeora",
    solutionItems: [
      { icon: Zap, title: "Bahasa natural", desc: "Ketik \"Rapat tim besok jam 10\" atau dalam English. Selesai." },
      { icon: Brain, title: "AI Dwibahasa", desc: "Langsung paham konteks dalam dua bahasa tanpa terjemahan." },
      { icon: Shield, title: "Deteksi konflik pintar", desc: "Langsung lihat masalah dan saran slot yang lebih baik." },
      { icon: Edit3, title: "Drag, resize & reschedule", desc: "Kalender interaktif penuh + ubah rencana cukup dengan kalimat." }
    ]
  }
};

const typewriterPhrases = [
  '"Meeting dengan tim besok jam 10 pagi"',
  '"Lunch with client next Friday at 1pm"',
  '"Review sprint mingguan tiap rabu"'
];

export default function LandingPage() {
  const router = useRouter();
  // Only the crossing of the threshold matters, not the pixel value — storing
  // window.scrollY re-rendered this whole page on every scroll frame.
  const [isScrolled, setIsScrolled] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const { locale: lang } = useI18n();
  const [demoInput, setDemoInput] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [demoMode, setDemoMode] = useState<'create' | 'reschedule'>('create');

  // Enhanced demo state
  const [dynamicEvent, setDynamicEvent] = useState<{ dayIndex: number, title: string, isConflict: boolean, time?: string, duration?: string } | null>(null);
  const [parsedData, setParsedData] = useState<{
    title: string;
    day: string;
    time: string;
    duration: string;
    intent: string;
    language: string;
  } | null>(null);
  const [alternatives, setAlternatives] = useState<Array<{ dayIndex: number; time: string; label: string }>>([]);
  const [selectedAltIndex, setSelectedAltIndex] = useState<number | null>(null);
  const [appliedMessage, setAppliedMessage] = useState<string | null>(null);

  // Typewriter states
  const [currentPhraseIdx, setCurrentPhraseIdx] = useState(0);
  const [typedText, setTypedText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  
  const { scrollY } = useScroll();
  const backgroundY = useTransform(scrollY, [0, 1000], ["0px", "200px"]);

  const t = content[lang];

  useEffect(() => {
    // Defer all setState into timeouts so the effect body stays free of
    // synchronous cascading updates (react-hooks/set-state-in-effect).
    if (!demoInput.trim()) {
      const clearTimer = window.setTimeout(() => {
        setDynamicEvent(null);
        setParsedData(null);
        setAlternatives([]);
        setAppliedMessage(null);
        setIsParsing(false);
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }

    const loadingTimer = window.setTimeout(() => {
      setIsParsing(true);
      setAppliedMessage(null);
      setSelectedAltIndex(null);
    }, 0);

    const timer = window.setTimeout(() => {
      const text = demoInput.toLowerCase();
      let dayIndex = 2;
      let title = demoMode === 'reschedule' ? "Rescheduled Meeting" : "New Event";
      let time = "10:00";
      let duration = "1 hour";

      // Day detection (improved)
      if (text.includes("senin") || text.includes("mon")) dayIndex = 0;
      else if (text.includes("selasa") || text.includes("tue")) dayIndex = 1;
      else if (text.includes("rabu") || text.includes("wed")) dayIndex = 2;
      else if (text.includes("kamis") || text.includes("thu")) dayIndex = 3;
      else if (text.includes("jumat") || text.includes("fri")) dayIndex = 4;
      else if (text.includes("sabtu") || text.includes("sat")) dayIndex = 5;
      else if (text.includes("minggu") || text.includes("sun")) dayIndex = 6;
      else if (text.includes("besok") || text.includes("tomorrow")) dayIndex = (new Date().getDay() + 6) % 7;

      // Basic title extraction
      const words = demoInput.split(" ");
      title = words.slice(0, 5).join(" ").replace(/\b(di|jam|hari|besok|pada|pukul|selama|meeting|rapat|with|dengan)\b/gi, '').trim() || title;

      // Time hints
      if (text.includes("10") || text.includes("pagi")) time = "10:00";
      else if (text.includes("14") || text.includes("2pm")) time = "14:00";
      else if (text.includes("jam 9") || text.includes("9am")) time = "09:00";

      if (text.includes("45") || text.includes("menit")) duration = "45 min";
      else if (text.includes("2 jam")) duration = "2 hours";

      const staticDays = [1, 3, 4];
      const isConflict = staticDays.includes(dayIndex);

      const newDynamic = { dayIndex, title, isConflict, time, duration };
      setDynamicEvent(newDynamic);

      // Structured parsed output
      setParsedData({
        title,
        day: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][dayIndex],
        time,
        duration,
        intent: demoMode === 'reschedule' ? "Reschedule" : "Create",
        language: /[\u00C0-\u017F\u1E00-\u1EFF]/.test(demoInput) || text.includes("besok") || text.includes("jam") ? "Indonesian" : "English"
      });

      // Generate 3 alternative slots (smart suggestions)
      const altDays = [dayIndex, (dayIndex + 1) % 7, (dayIndex + 2) % 7];
      const alts = altDays.map((d, idx) => ({
        dayIndex: d,
        time: idx === 0 ? "11:00" : idx === 1 ? "15:30" : "09:30",
        label: `${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][d]} ${idx === 0 ? "11:00" : idx === 1 ? "15:30" : "09:30"}`
      }));
      setAlternatives(alts);

      setIsParsing(false);
    }, 650);

    return () => {
      window.clearTimeout(loadingTimer);
      window.clearTimeout(timer);
    };
  }, [demoInput, demoMode]);

  useEffect(() => {
    const currentPhrase = typewriterPhrases[currentPhraseIdx];
    const typingSpeed = isDeleting ? 30 : 70;
    
    const timer = setTimeout(() => {
      if (!isDeleting && typedText === currentPhrase) {
        setTimeout(() => setIsDeleting(true), 2000);
      } else if (isDeleting && typedText === "") {
        setIsDeleting(false);
        setCurrentPhraseIdx((prev) => (prev + 1) % typewriterPhrases.length);
      } else {
        setTypedText(currentPhrase.substring(0, typedText.length + (isDeleting ? -1 : 1)));
      }
    }, typingSpeed);

    return () => clearTimeout(timer);
  }, [typedText, isDeleting, currentPhraseIdx]);

  useEffect(() => {
    // If already logged in, redirect to dashboard
    const token = localStorage.getItem("token");
    if (token) {
      router.push("/dashboard");
      return;
    }

    const handleScroll = () => {
      setIsScrolled((current) => {
        const next = window.scrollY > 20;
        return next === current ? current : next;
      });
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [router]);

  return (
    <div className="min-h-screen overflow-x-hidden selection:bg-violet-100 selection:text-violet-900 dark:selection:bg-violet-900/50 dark:selection:text-violet-200">
      {/* ─── NAVBAR ─── */}
      <nav
        className={`fixed top-0 w-full z-50 border-b transition-colors duration-300 ${
          isScrolled
            ? "border-black/5 bg-white/70 backdrop-blur-xl dark:border-white/5 dark:bg-zinc-950/70"
            : "border-transparent bg-transparent"
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center group">
            <Image
              src="/logomark_text_lightmode.png"
              alt="Timeora Logo"
              width={585}
              height={148}
              priority
              className="block h-6 w-auto sm:h-7 sm:w-[111px] object-contain transition-transform group-hover:scale-102 dark:hidden"
            />
            <Image
              src="/logomark_text.png"
              alt="Timeora Logo"
              width={588}
              height={166}
              priority
              className="hidden h-6 w-auto sm:h-7 sm:w-[99px] object-contain transition-transform group-hover:scale-102 dark:block"
            />
          </Link>
          <div className="flex items-center gap-0.5 sm:gap-3">
            <LanguageToggle compact className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0" />
            <ThemeToggle className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0" />
            <Link
              href="/login"
              className="type-label inline-flex items-center whitespace-nowrap text-[13px] sm:text-sm text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 transition-colors px-2 py-2 sm:px-4"
            >
              {t.signIn}
            </Link>
            <Link
              href="/register"
              className="type-label whitespace-nowrap text-[13px] sm:text-sm bg-primary text-primary-foreground px-3 py-2 sm:px-5 sm:py-2.5 rounded-xl hover:bg-primary/90 transition-all shadow-sm hover:shadow-md hover:-translate-y-0.5"
            >
              {t.getStarted}
            </Link>
          </div>
        </div>
      </nav>

      {/* ─── HERO ─── */}
      <section className="relative pt-32 pb-20 sm:pt-40 sm:pb-28 px-6">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-20 left-1/2 -translate-x-1/2 w-[800px] h-[600px] bg-gradient-to-b from-violet-200/50 dark:from-violet-900/20 via-fuchsia-100/30 dark:via-fuchsia-900/10 to-transparent rounded-full blur-3xl" />
          <motion.div
            style={{ y: backgroundY }}
            className="absolute -inset-y-40 inset-x-0 opacity-[0.4] dark:opacity-[0.07]"
          >
            <div 
              className="w-full h-full"
              style={{
                backgroundImage: "linear-gradient(#e2e8f0 1px, transparent 1px), linear-gradient(90deg, #e2e8f0 1px, transparent 1px)",
                backgroundSize: "40px 40px",
              }} 
            />
          </motion.div>
        </div>



        <motion.div 
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="relative max-w-4xl mx-auto text-center"
        >
          <motion.div 
            initial={false}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/80 dark:bg-zinc-900/80 backdrop-blur-sm border border-violet-100 dark:border-violet-800 shadow-sm text-sm text-violet-700 dark:text-violet-300 font-medium mb-8"
          >
            <Sparkles className="w-4 h-4" />
            <span>{t.heroBadge}</span>
            <ChevronRight className="w-3.5 h-3.5 opacity-60" />
          </motion.div>

          <h1 className="type-display text-5xl sm:text-6xl lg:text-7xl mb-6">
            {t.heroTitlePrefix}{" "}
            {/* pb reserves room for descenders — `type-display` uses line-height:1,
                so the "g" in English/Indonesian hangs below the content box and the
                underline used to cut straight through it. em keeps it responsive. */}
            <span className="relative inline-block pb-[0.28em]">
              <span className="bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 bg-clip-text text-transparent">
                {t.heroTitleHighlight}
              </span>
              {/* A scaled SVG squiggle broke into segments at wide viewports and
                  cut through the descenders at narrow ones. A gradient bar holds
                  its shape at every width and reveals with the same timing. */}
              <motion.span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-1 left-0 h-[0.07em] w-full origin-left rounded-full bg-gradient-to-r from-violet-600 to-blue-600"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1], delay: 0.4 }}
              />
            </span>
          </h1>

          <p className="type-body text-lg sm:text-xl text-slate-500 dark:text-zinc-400 max-w-2xl mx-auto mb-10">
            {t.heroDescStart} <span className="type-label text-slate-700 dark:text-zinc-300 bg-white dark:bg-zinc-900 px-2 py-0.5 rounded-md border border-slate-200 dark:border-zinc-700 shadow-sm min-w-[280px] inline-block text-left relative after:content-['|'] after:animate-pulse after:ml-0.5">{typedText}</span> 
            <br className="hidden sm:block" /> {t.heroDescEnd}
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href="/register"
              className="group bg-primary text-primary-foreground px-8 py-4 rounded-2xl text-base font-semibold hover:bg-primary/90 transition-colors shadow-xl shadow-primary/20 hover:shadow-2xl hover:shadow-primary/30"
            >
              <motion.span
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="flex items-center gap-2"
              >
                {t.heroCtaFree}
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </motion.span>
            </Link>
            <Link
              href="https://github.com/bagusardin25/Timeora"
              target="_blank"
              rel="noopener noreferrer"
              className="px-8 py-4 rounded-2xl text-base font-medium text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 bg-white/50 dark:bg-zinc-900/50 backdrop-blur-sm hover:bg-white dark:hover:bg-zinc-800 transition-colors shadow-sm hover:shadow-md"
            >
              <motion.span
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="flex items-center gap-2"
              >
                <GithubIcon className="w-5 h-5" />
                {t.heroCtaGithub}
              </motion.span>
            </Link>
          </div>

        </motion.div>
      </section>

      {/* ─── DEMO PREVIEW ─── */}
      <section className="relative px-6 pb-20 sm:pb-32">
        <div className="max-w-5xl mx-auto mb-8 text-center">
          <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[2px] font-semibold text-violet-600 dark:text-violet-400 mb-3">
            {t.demoEyebrow}
          </div>
          <h3 className="type-title text-2xl sm:text-3xl">
            {t.demoTitleStart}
            <span className="text-violet-600 dark:text-violet-400">{t.demoTitleHighlight}</span>
          </h3>
          <p className="text-slate-500 dark:text-zinc-400 mt-2 max-w-md mx-auto leading-relaxed">
            {t.demoSub}
          </p>
        </div>
        <motion.div 
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-5xl mx-auto"
        >
          <div className="relative rounded-3xl border border-slate-200/60 dark:border-white/5 bg-white/60 dark:bg-zinc-900/60 backdrop-blur-xl shadow-[0_30px_80px_-20px_rgba(0,0,0,0.12)] dark:shadow-[0_30px_80px_-20px_rgba(0,0,0,0.5)] overflow-hidden ring-1 ring-slate-100 dark:ring-zinc-800">
            {/* Fake Browser Chrome */}
            <div className="flex items-center gap-2 px-4 py-3.5 border-b border-slate-200/60 dark:border-white/5 bg-slate-50/80 dark:bg-zinc-900/80">
              <div className="flex items-center gap-1.5 ml-2">
                <div className="w-3 h-3 rounded-full bg-red-400 shadow-sm" />
                <div className="w-3 h-3 rounded-full bg-amber-400 shadow-sm" />
                <div className="w-3 h-3 rounded-full bg-green-400 shadow-sm" />
              </div>
              <div className="flex-1 flex justify-center">
                <div className="flex items-center gap-2 px-4 sm:px-6 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 shadow-sm text-xs font-medium text-slate-500 dark:text-zinc-400 w-48 sm:w-80 justify-center">
                  <svg className="w-3 h-3 text-emerald-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
                  </svg>
                  <span className="truncate">timeora.com</span>
                </div>
              </div>
            </div>
            {/* App Preview Content */}
            <div className="p-4 sm:p-10 space-y-6 sm:space-y-8 bg-gradient-to-b from-white to-slate-50/50 dark:from-zinc-900 dark:to-zinc-950/50">
              {/* Mode Switcher */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={demoMode === 'create'}
                  onClick={() => { setDemoMode('create'); setDemoInput(""); }}
                  className={`px-4 py-1.5 text-sm rounded-full transition ${demoMode === 'create' ? 'bg-primary text-primary-foreground' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-200 dark:hover:bg-zinc-700'}`}
                >
                  {t.demoModeCreate}
                </button>
                <button
                  type="button"
                  aria-pressed={demoMode === 'reschedule'}
                  onClick={() => { setDemoMode('reschedule'); setDemoInput(""); }}
                  className={`px-4 py-1.5 text-sm rounded-full transition ${demoMode === 'reschedule' ? 'bg-primary text-primary-foreground' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-200 dark:hover:bg-zinc-700'}`}
                >
                  {t.demoModeReschedule}
                </button>
                <div className="ml-auto text-xs text-slate-400">{t.demoModeHint}</div>
              </div>

              {/* Command Bar Preview */}
              <div className="flex items-center gap-3 sm:gap-4 p-4 sm:p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 shadow-sm focus-within:ring-2 focus-within:ring-violet-500/50 transition-all duration-300">
                <div className="p-2 sm:p-3 bg-gradient-to-br from-violet-100 to-indigo-100 rounded-xl shadow-inner hidden sm:block relative">
                  {isParsing ? (
                    <Loader2 className="w-6 h-6 text-violet-600 animate-spin" />
                  ) : (
                    <Bot className="w-6 h-6 text-violet-600" />
                  )}
                </div>
                <div className="flex-1">
                  <div className="text-[10px] sm:text-xs font-bold text-violet-500 dark:text-violet-400 uppercase tracking-wider mb-0.5 sm:mb-1">
                    AI Assistant • {demoMode === 'create' ? 'Create' : 'Reschedule'}
                  </div>
                  <input
                    type="text"
                    value={demoInput}
                    onChange={(e) => setDemoInput(e.target.value)}
                    placeholder={lang === 'id' 
                      ? (demoMode === 'reschedule' ? "Coba: 'Pindahkan rapat Ari ke Jumat jam 14'" : "Coba: 'Rapat tim besok jam 10 pagi'") 
                      : (demoMode === 'reschedule' ? "Reschedule my meeting with Ari to Friday 2pm" : "Try: 'Team meeting tomorrow at 10am'")}
                    className="w-full bg-transparent border-none focus:outline-none font-medium text-slate-700 dark:text-zinc-300 text-sm sm:text-lg leading-snug placeholder:text-slate-400/70"
                  />
                </div>
                <kbd className="hidden sm:flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-sm font-semibold text-slate-500 dark:text-zinc-400 shadow-sm">
                  ⌘ K
                </kbd>
              </div>

              {/* Structured Output */}
              {parsedData && (
                <div className="rounded-2xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{t.demoParsedResult}</div>
                    {appliedMessage && (
                      <div className="text-xs bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 px-2.5 py-0.5 rounded-full">{appliedMessage}</div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 text-sm">
                    <div><span className="text-slate-500 dark:text-zinc-400">{t.demoFieldTitle}:</span> <span className="font-medium">{parsedData.title}</span></div>
                    <div><span className="text-slate-500 dark:text-zinc-400">{t.demoFieldDay}:</span> <span className="font-medium">{parsedData.day}</span></div>
                    <div><span className="text-slate-500 dark:text-zinc-400">{t.demoFieldTime}:</span> <span className="font-medium">{parsedData.time}</span></div>
                    <div><span className="text-slate-500 dark:text-zinc-400">{t.demoFieldDuration}:</span> <span className="font-medium">{parsedData.duration}</span></div>
                    <div><span className="text-slate-500 dark:text-zinc-400">{t.demoFieldIntent}:</span> <span className="font-medium">{parsedData.intent}</span></div>
                    <div><span className="text-slate-500 dark:text-zinc-400">{t.demoFieldLanguage}:</span> <span className="font-medium">{parsedData.language}</span></div>
                  </div>
                </div>
              )}

              {/* Calendar Grid Preview */}
              <div className="flex flex-col sm:grid sm:grid-cols-7 gap-px rounded-2xl overflow-hidden border border-slate-200 dark:border-zinc-700 shadow-sm bg-slate-200/50 dark:bg-zinc-800/50">
                <div className="hidden sm:contents">
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                    <div key={day} className="bg-slate-50/90 dark:bg-zinc-800/90 backdrop-blur-md px-3 py-3 text-center text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                      {day}
                    </div>
                  ))}
                </div>
                {Array.from({ length: 7 }, (_, i) => {
                  const hasStatic = [1, 3, 4].includes(i);
                  const hasDynamic = dynamicEvent?.dayIndex === i;
                  const isVisibleOnMobile = hasStatic || hasDynamic;
                  
                  return (
                  <div key={i} className={`${isVisibleOnMobile ? "block" : "hidden sm:block"} bg-white dark:bg-zinc-900 h-auto sm:h-28 p-4 sm:p-2.5 relative group hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors`}>
                    <div className="flex sm:block items-start gap-4">
                      <span className="text-sm font-medium text-slate-400 dark:text-zinc-500 group-hover:text-slate-600 dark:group-hover:text-zinc-300 transition-colors w-12 sm:w-auto shrink-0 mt-0.5 sm:mt-0">
                        <span className="sm:hidden">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]} </span>
                        {i + 1}
                      </span>
                      <div className="flex-1 flex flex-col gap-2 sm:block sm:space-y-0 relative">
                        {i === 1 && (
                          <motion.div 
                            initial={{ opacity: 0, scale: 0.9 }}
                            whileInView={{ opacity: 1, scale: 1 }}
                            className="sm:mt-2 text-xs font-semibold text-white bg-gradient-to-r from-violet-500 to-indigo-500 rounded-lg px-2.5 py-1.5 truncate shadow-md"
                          >
                            Team Standup
                          </motion.div>
                        )}
                        {i === 3 && (
                          <motion.div 
                            initial={{ opacity: 0, scale: 0.9 }}
                            whileInView={{ opacity: 1, scale: 1 }}
                            className="sm:mt-2 text-xs font-semibold text-white bg-gradient-to-r from-amber-500 to-orange-500 rounded-lg px-2.5 py-1.5 truncate shadow-md"
                          >
                            Client Call
                          </motion.div>
                        )}
                        {i === 4 && (
                          <>
                            <motion.div 
                              initial={{ opacity: 0, scale: 0.9 }}
                              whileInView={{ opacity: 1, scale: 1 }}
                              className="sm:mt-2 text-xs font-semibold text-white bg-gradient-to-r from-emerald-500 to-teal-500 rounded-lg px-2.5 py-1.5 truncate shadow-md"
                            >
                              Sprint Review
                            </motion.div>
                            {!hasDynamic && (
                              <motion.div 
                                initial={{ opacity: 0, scale: 0.9 }}
                                whileInView={{ opacity: 1, scale: 1 }}
                                className="sm:mt-1.5 text-xs font-bold text-rose-700 bg-rose-100 rounded-lg px-2.5 py-1.5 truncate border border-rose-200 shadow-sm"
                              >
                                ⚠ {lang === 'id' ? 'Bentrok' : 'Conflict Detected'}
                              </motion.div>
                            )}
                          </>
                        )}
                        
                        {/* Dynamic / Proposed Event */}
                        <AnimatePresence>
                          {hasDynamic && (
                            <motion.div 
                              initial={{ opacity: 0, y: -10, scale: 0.9 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.9 }}
                              className="sm:mt-1.5 text-xs font-semibold text-white bg-gradient-to-r from-fuchsia-500 to-pink-500 rounded-lg px-2.5 py-1.5 truncate shadow-md relative z-10 border border-fuchsia-400"
                            >
                              {demoMode === 'reschedule' ? '↻ ' : '✨ '}{dynamicEvent.title} {dynamicEvent.time && `• ${dynamicEvent.time}`}
                            </motion.div>
                          )}
                          {hasDynamic && dynamicEvent.isConflict && (
                            <motion.div 
                              initial={{ opacity: 0, scale: 0.9 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.9 }}
                              className="sm:mt-1.5 text-xs font-bold text-rose-700 bg-rose-100 rounded-lg px-2.5 py-1.5 truncate border border-rose-200 shadow-sm"
                            >
                              ⚠ {lang === 'id' ? 'Bentrok!' : 'Conflict!'}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  </div>
                )})}
              </div>

              {/* Alternative Slots */}
              {alternatives.length > 0 && (
                <div>
                  <div className="text-xs uppercase tracking-wider font-semibold text-slate-500 dark:text-zinc-400 mb-2 flex items-center gap-2">
                    {t.demoAlternatives}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {alternatives.map((alt, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          const newEvent = { 
                            dayIndex: alt.dayIndex, 
                            title: dynamicEvent?.title || "Proposed Slot", 
                            isConflict: [1,3,4].includes(alt.dayIndex),
                            time: alt.time,
                            duration: dynamicEvent?.duration || "1 hour"
                          };
                          setDynamicEvent(newEvent);
                          setSelectedAltIndex(idx);
                          setAppliedMessage(`${t.demoApplied} ✓`);
                          setTimeout(() => setAppliedMessage(null), 1800);
                        }}
                        className={`px-3 py-1.5 text-xs rounded-xl border transition ${selectedAltIndex === idx 
                          ? 'bg-violet-600 text-white border-violet-600' 
                          : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-700 hover:border-violet-300'}`}
                      >
                        {alt.label}
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-1.5">{t.demoAlternativesNote}</div>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </section>

      {/* ─── PROBLEM / SOLUTION ─── */}
      <section className="px-6 py-16 sm:py-20 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl sm:text-5xl font-bold tracking-tight mb-4">
              {t.problemSolutionTitle}
            </h2>
            <p className="text-slate-500 dark:text-zinc-400 text-lg max-w-xl mx-auto">
              {lang === 'id' 
                ? "Lihat bagaimana Timeora mengubah bagian paling menyebalkan dari penjadwalan." 
                : "See how Timeora transforms the painful parts of scheduling."}
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-8">
            {/* Old Way */}
            <div className="rounded-3xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-8">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 text-sm font-semibold mb-6">
                {t.problemSubtitle}
              </div>
              <div className="space-y-6">
                {t.problemItems.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <div key={index} className="flex gap-4">
                      <div className="mt-1">
                        <Icon className="w-5 h-5 text-rose-500" />
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{item.title}</div>
                        <div className="text-sm text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">{item.desc}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Timeora Way */}
            <div className="rounded-3xl border border-violet-200 dark:border-violet-800 bg-violet-50/50 dark:bg-zinc-900 p-8 relative overflow-hidden">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 text-sm font-semibold mb-6">
                {t.solutionSubtitle}
              </div>
              <div className="space-y-6">
                {t.solutionItems.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <div key={index} className="flex gap-4">
                      <div className="mt-1">
                        <Icon className="w-5 h-5 text-emerald-500" />
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{item.title}</div>
                        <div className="text-sm text-slate-600 dark:text-zinc-400 mt-1 leading-relaxed">{item.desc}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Subtle glow */}
              <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-violet-400/10 rounded-full blur-3xl pointer-events-none" />
            </div>
          </div>
        </div>
      </section>

      {/* ─── PROOF ───
          Deliberately not a customer-logo wall. This is a hackathon project in
          open beta with no paying users, so every number here is something a
          reader can go and check for themselves. */}
      <section className="px-6 py-14 border-y border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/50">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="type-title text-2xl sm:text-3xl mb-3">
              {t.socialProof}
            </h2>
            <p className="text-slate-500 dark:text-zinc-400 max-w-xl mx-auto leading-relaxed">
              {t.proofSub}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {t.proofItems.map((item, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-6 py-6"
              >
                <div className="type-title text-3xl text-violet-600 dark:text-violet-400 mb-2">
                  {item.metric}
                </div>
                <div className="font-semibold text-slate-900 dark:text-white text-sm">
                  {item.label}
                </div>
                <div className="text-sm text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                  {item.detail}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 text-center">
            <Link
              href="https://github.com/bagusardin25/Timeora#quality-evidence"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-sm font-semibold text-violet-600 dark:text-violet-400 hover:underline"
            >
              {t.proofCta}
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* ─── FEATURES ─── */}
      <section className="px-6 py-20 sm:py-32 bg-white dark:bg-zinc-900 border-t border-slate-100 dark:border-zinc-800">
        <div className="max-w-6xl mx-auto">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-20"
          >
            <h2 className="text-3xl sm:text-5xl font-bold tracking-tight mb-6">
              {t.featuresSectionTitleStart} <span className="bg-gradient-to-r from-violet-600 to-indigo-600 bg-clip-text text-transparent">{t.featuresSectionTitleHighlight}</span>
            </h2>
            <p className="text-slate-500 dark:text-zinc-400 max-w-xl mx-auto text-lg sm:text-xl">
              {t.featuresSectionSub} <span className="text-violet-600 dark:text-violet-400 font-medium">Bilingual by design.</span>
            </p>
          </motion.div>

          <div className="grid sm:grid-cols-3 gap-8">
            {[
              { icon: Brain, color: "violet" },
              { icon: Zap, color: "emerald" },
              { icon: Shield, color: "rose" },
            ].map((feature, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: idx * 0.1 }}
                className={`group relative p-8 rounded-3xl border border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 transition-all duration-300 hover:shadow-2xl ${
                  feature.color === "violet" ? "hover:border-violet-100 dark:hover:border-violet-800 hover:shadow-violet-500/5" :
                  feature.color === "emerald" ? "hover:border-emerald-100 dark:hover:border-emerald-800 hover:shadow-emerald-500/5" :
                  "hover:border-rose-100 dark:hover:border-rose-800 hover:shadow-rose-500/5"
                }`}
              >
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-6 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 shadow-sm ${
                    feature.color === "violet"
                      ? "bg-violet-100 dark:bg-violet-900/30 text-violet-600 dark:text-violet-400"
                      : feature.color === "emerald"
                      ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400"
                      : "bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  <feature.icon className="w-7 h-7" />
                </div>
                <h3 className="type-title text-2xl mb-3">{t.features[idx].title}</h3>
                <p className="text-slate-500 dark:text-zinc-400 leading-relaxed text-lg">{t.features[idx].desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── BILINGUAL ADVANTAGE ─── */}
      <section className="px-6 py-16 sm:py-20 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 text-xs font-semibold tracking-widest mb-4">
            {t.demoDifferentiator}
          </div>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight mb-4">
            {t.bilingualAdvantageTitle}
          </h2>
          <p className="text-lg text-slate-600 dark:text-zinc-400 max-w-2xl mx-auto mb-8">
            {t.bilingualAdvantageDesc}
          </p>

          <div className="grid sm:grid-cols-2 gap-4 max-w-2xl mx-auto text-left">
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
              <div className="font-semibold mb-1 text-sm text-violet-600">🇮🇩 Indonesian</div>
              <div className="text-sm text-slate-500">&ldquo;Rapat tim marketing besok jam 14.00 selama 45 menit&rdquo;</div>
            </div>
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
              <div className="font-semibold mb-1 text-sm text-violet-600">🇬🇧 English</div>
              <div className="text-sm text-slate-500">&ldquo;Marketing sync tomorrow at 2pm for 45 minutes&rdquo;</div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── INTEGRATIONS & TRUST ─── */}
      <section className="px-6 py-16 sm:py-20 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/50">
        <div className="max-w-6xl mx-auto">
          {/* Integrations */}
          <div className="text-center mb-10">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight mb-3">
              {t.integrationsTitle}
            </h2>
            <p className="text-slate-500 dark:text-zinc-400 text-lg max-w-md mx-auto">
              {t.integrationsSub}
            </p>
          </div>

          {/* Only providers the app actually touches. Calendar apps are live
              through .ics export/import; the rest have encrypted token storage
              in place but no live two-way sync yet, and say so. */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
            {[
              { name: "Google Calendar", color: "#4285F4", live: true },
              { name: "Outlook", color: "#0078D4", live: true },
              { name: "Slack", color: "#4A154B", live: false },
              { name: "Zoom", color: "#2D8CFF", live: false },
              { name: "Notion", color: "#111827", live: false },
            ].map((tool, idx) => (
              <div 
                key={idx} 
                className="group flex items-center gap-3 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 hover:border-violet-200 dark:hover:border-violet-800 transition-all hover:shadow-sm"
              >
                {/* Real brand logo SVGs (inline for performance & no external deps) */}
                {tool.name === "Google Calendar" && (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="3" y="4" width="18" height="17" rx="2" fill="#4285F4"/>
                    <path d="M8 2v4M16 2v4M3 10h18" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                    <circle cx="8" cy="14" r="1.5" fill="white"/>
                    <circle cx="12" cy="14" r="1.5" fill="white"/>
                    <circle cx="16" cy="14" r="1.5" fill="white"/>
                    <circle cx="8" cy="18" r="1.5" fill="white"/>
                    <circle cx="12" cy="18" r="1.5" fill="white"/>
                  </svg>
                )}
                {tool.name === "Outlook" && (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="2" y="4" width="20" height="16" rx="2" fill="#0078D4"/>
                    <path d="M6 8h12M6 12h8M6 16h6" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                    <path d="M18 8l-4 4 4 4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
                {tool.name === "Slack" && (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M8.5 4C7.67 4 7 4.67 7 5.5v3h-1.5C4.67 8.5 4 9.17 4 10v3.5c0 .83.67 1.5 1.5 1.5H7v3c0 .83.67 1.5 1.5 1.5h3.5c.83 0 1.5-.67 1.5-1.5v-3h1.5c.83 0 1.5-.67 1.5-1.5V10c0-.83-.67-1.5-1.5-1.5H13V5.5c0-.83-.67-1.5-1.5-1.5H8.5z" fill="#4A154B"/>
                    <path d="M15.5 20c.83 0 1.5-.67 1.5-1.5v-3h1.5c.83 0 1.5-.67 1.5-1.5V10c0-.83-.67-1.5-1.5-1.5H17V5.5c0-.83-.67-1.5-1.5-1.5h-3.5c-.83 0-1.5.67-1.5 1.5v3H9c-.83 0-1.5.67-1.5 1.5v3.5c0 .83.67 1.5 1.5 1.5H11v3c0 .83.67 1.5 1.5 1.5h3z" fill="#36C5F0"/>
                  </svg>
                )}
                {tool.name === "Notion" && (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="3" y="3" width="18" height="18" rx="3" fill="#111827"/>
                    <path d="M8 16V8l8 8V8" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
                {tool.name === "Zoom" && (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="3" y="5" width="14" height="14" rx="2" fill="#2D8CFF"/>
                    <path d="M17 9l4-2v10l-4-2" fill="#2D8CFF"/>
                  </svg>
                )}
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-sm text-slate-700 dark:text-zinc-200 group-hover:text-slate-900 dark:group-hover:text-white transition-colors">
                    {tool.name}
                  </span>
                  <span
                    className={`block text-[11px] font-medium ${
                      tool.live
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400 dark:text-zinc-500"
                    }`}
                  >
                    {tool.live ? t.integrationLive : t.integrationSoon}
                  </span>
                </span>
              </div>
            ))}
          </div>

          <p className="text-center text-sm text-slate-500 dark:text-zinc-400 max-w-2xl mx-auto mb-12 leading-relaxed">
            {t.integrationsNote}
          </p>

          {/* Trust Grid */}
          <div className="text-center mb-6">
            <h3 className="text-xl font-semibold mb-6">{t.trustTitle}</h3>
          </div>
          <div className="flex flex-wrap justify-center gap-3 max-w-3xl mx-auto">
            {t.trustItems.map((item, idx) => (
              <div 
                key={idx} 
                className="flex items-center gap-2 px-4 py-2 rounded-full border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm font-medium text-slate-600 dark:text-zinc-400"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                {item}
              </div>
            ))}
          </div>

        </div>
      </section>

      {/* ─── HOW IT WORKS ─── */}
      <section className="relative px-6 py-20 sm:py-32 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/50 overflow-hidden">
        {/* Subtle Background Ornaments */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-[800px] h-[400px] bg-gradient-to-b from-violet-100/50 dark:from-violet-900/10 to-transparent blur-3xl opacity-50" />
          <div 
            className="absolute inset-0 opacity-[0.3] dark:opacity-[0.05]"
            style={{
              backgroundImage: "radial-gradient(#94a3b8 1px, transparent 1px)",
              backgroundSize: "24px 24px"
            }}
          />
        </div>

        <div className="relative z-10 max-w-4xl mx-auto">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-20"
          >
            <h2 className="text-3xl sm:text-5xl font-bold tracking-tight mb-6">
              {t.howItWorksTitle}
            </h2>
            <p className="text-slate-500 dark:text-zinc-400 text-lg sm:text-xl">{t.howItWorksSub}</p>
          </motion.div>

          <div className="space-y-12 sm:space-y-16">
            {[
              { step: "01", icon: Sparkles },
              { step: "02", icon: Zap },
              { step: "03", icon: CheckCircle2 },
            ].map((item, i) => (
              <motion.div 
                key={i} 
                initial={{ opacity: 0, x: -20 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.15 }}
                className="flex items-start gap-6 sm:gap-8 group"
              >
                <div className="flex-shrink-0 w-12 h-12 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 shadow-sm flex items-center justify-center group-hover:bg-violet-600 group-hover:border-violet-600 group-hover:shadow-violet-200 dark:group-hover:shadow-violet-900 transition-all duration-300">
                  <item.icon className="w-5 h-5 text-slate-400 dark:text-zinc-500 group-hover:text-white transition-colors duration-300" />
                </div>
                <div className="pt-0">
                  <div className="text-xs font-black text-violet-500 tracking-widest uppercase mb-1.5">
                    {t.demoStep} {item.step}
                  </div>
                  <h3 className="type-title text-xl sm:text-2xl mb-2 sm:mb-3">{t.steps[i].title}</h3>
                  <p className="text-slate-500 dark:text-zinc-400 leading-relaxed text-base sm:text-lg">{t.steps[i].desc}</p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── FAQ ─── */}
      <section className="px-6 py-20 sm:py-32 bg-white dark:bg-zinc-900 border-t border-slate-100 dark:border-zinc-800">
        <div className="max-w-3xl mx-auto">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-center mb-16"
          >
            <div className="w-12 h-12 bg-violet-100 dark:bg-violet-900/30 text-violet-600 dark:text-violet-400 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <MessageCircleQuestion className="w-6 h-6" />
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight mb-4">
              {t.faqTitle}
            </h2>
            <p className="text-slate-500 dark:text-zinc-400 text-lg">
              {t.faqSub}
            </p>
          </motion.div>

          <div className="space-y-4">
            {FAQS.map((faq, index) => (
              <motion.div 
                key={index}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: index * 0.1 }}
                className="border border-slate-200 dark:border-zinc-700 rounded-2xl overflow-hidden bg-white dark:bg-zinc-900 hover:border-violet-200 dark:hover:border-violet-800 transition-colors"
              >
                <button
                  onClick={() => setOpenFaq(openFaq === index ? null : index)}
                  className="w-full flex items-center justify-between p-6 text-left"
                  aria-expanded={openFaq === index}
                  aria-controls={`faq-answer-${index}`}
                >
                  <span className="text-lg font-semibold text-slate-800 dark:text-zinc-200">
                    {lang === 'id' ? faq.questionId : faq.questionEn}
                  </span>
                  <ChevronDown className={`w-5 h-5 text-slate-400 dark:text-zinc-500 transition-transform duration-300 ${openFaq === index ? "rotate-180" : ""}`} />
                </button>
                <AnimatePresence>
                  {openFaq === index && (
                    <motion.div
                      id={`faq-answer-${index}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="p-6 pt-0 text-slate-500 dark:text-zinc-400 leading-relaxed">
                        {lang === 'id' ? faq.answerId : faq.answerEn}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── CTA ─── */}
      <section className="px-6 py-20 sm:py-32 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="max-w-4xl mx-auto text-center"
        >
          <div className="p-12 sm:p-20 rounded-[2.5rem] bg-zinc-950 text-white relative overflow-hidden shadow-2xl">
            {/* Glow */}
            <div className="absolute top-0 right-0 w-96 h-96 bg-violet-600/30 rounded-full blur-[100px] pointer-events-none" />
            <div className="absolute bottom-0 left-0 w-80 h-80 bg-blue-600/20 rounded-full blur-[80px] pointer-events-none" />

            <div className="relative z-10">
              <h2 className="text-4xl sm:text-5xl font-bold tracking-tight mb-6 leading-tight">
                {t.ctaTitle}
              </h2>
              <p className="text-zinc-400 text-lg sm:text-xl mb-10 max-w-xl mx-auto leading-relaxed">
                {t.ctaSub}
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <Link
                  href="/register"
                  className="group bg-white text-zinc-950 px-10 py-4 rounded-2xl text-lg font-bold hover:bg-zinc-100 transition-colors shadow-[0_0_40px_rgba(255,255,255,0.2)] hover:shadow-[0_0_60px_rgba(255,255,255,0.3)]"
                >
                  <motion.span
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    className="flex items-center gap-2"
                  >
                    {t.ctaButton}
                    <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                  </motion.span>
                </Link>
                <Link href="/login" className="text-sm text-zinc-400 hover:text-white transition-colors">
                  {t.signInPrompt}
                </Link>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ─── FOOTER ─── */}
      <footer className="px-6 py-12 border-t border-slate-100 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <Image
              src="/logomark_lightmode.png"
              alt="Timeora Logo"
              width={474}
              height={403}
              className="block dark:hidden w-8 h-8 object-contain"
            />
            <Image
              src="/logomark.png"
              alt="Timeora Logo"
              width={627}
              height={502}
              className="hidden dark:block w-8 h-8 object-contain"
            />
            <span className="text-lg font-bold text-slate-800 dark:text-zinc-200 tracking-tight">Timeora</span>
            <span className="text-sm text-slate-400 dark:text-zinc-500 ml-4 hidden sm:block">
              {t.footerBuiltFor}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-sm font-medium text-slate-500 dark:text-zinc-400">
            <Link href="/privacy" className="hover:text-slate-900 dark:hover:text-zinc-100 transition-colors py-3 sm:py-0">
              {t.footerPrivacy}
            </Link>
            <Link href="/terms" className="hover:text-slate-900 dark:hover:text-zinc-100 transition-colors py-3 sm:py-0">
              {t.footerTerms}
            </Link>
            <a
              href="https://github.com/bagusardin25/Timeora"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-slate-900 dark:hover:text-zinc-100 transition-colors flex items-center gap-2 py-3 sm:py-0"
            >
              <GithubIcon className="w-5 h-5" />
              GitHub
            </a>
            <span>By Bagus Ardin Prayoga</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
