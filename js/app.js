/**
 * القرآن الكريم - Main App
 * Uses Quran.com API v4 + Al-Quran Cloud API (alquran.cloud)
 */

'use strict';

// ═══════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════
const CONFIG = {
    // Primary: Alquran.cloud - Free, reliable, no auth needed
    API_BASE: 'https://api.alquran.cloud/v1',
    // Fallback: Quran.com API
    API_BASE2: 'https://api.qurancdn.com/api/qdc',
    // Audio CDNs
    AUDIO_CDN: 'https://cdn.islamic.network/quran/audio',
    AUDIO_CDN2: 'https://verses.quran.com',
    // Translations
    TRANSLATION_ID: 85, // English - Sahih International (alquran.cloud)
};

// Reciter mapping for alquran.cloud
const RECITERS = {
    1: { id: 'ar.abdulbasitmurattal', name: 'عبد الباسط - مرتّل', audio: 'AbdulSamad_64kbps_QuranExplorer.Com' },
    2: { id: 'ar.abdulbaset', name: 'عبد الباسط - مجوّد', audio: 'Abdul_Basit_Murattal_192kbps' },
    3: { id: 'ar.husary', name: 'محمود خليل الحصري', audio: 'Husary_128kbps' },
    4: { id: 'ar.minshawi', name: 'محمد صديق المنشاوي', audio: 'Minshawy_Murattal_128kbps' },
    5: { id: 'ar.saoodshuraym', name: 'سعد الغامدي', audio: 'Ghamadi_40kbps' },
    6: { id: 'ar.mahermuaiqly', name: 'ماهر المعيقلي', audio: 'Maher_AlMuaiqly_64kbps' },
    7: { id: 'ar.alafasy', name: 'مشاري راشد العفاسي', audio: 'Alafasy_128kbps' },
};

// ═══════════════════════════════════════
// STATE
// ═══════════════════════════════════════
const State = {
    currentPage: 'home',
    currentSurah: null,
    currentSurahData: null,
    allSurahs: [],
    surahCache: {},      // surahNumber -> ayahs data
    translationCache: {}, // surahNumber -> translations
    settings: {
        theme: 'dark',
        reciter: 1,
        translation: 'none',
        fontSize: 1.6,
        tashkeel: 'on',
    },
    bookmarks: [],   // { surahNum, ayahNum, text, date }
    stats: {
        sessions: 0,
        streak: 0,
        lastDate: null,
    },
    audio: {
        el: null,
        playing: false,
        surahNum: null,
        ayahNum: null,
        autoplay: true,
    },
    selectedAyah: null,
};

// ═══════════════════════════════════════
// STORAGE
// ═══════════════════════════════════════
const Store = {
    get: (key, def = null) => {
        try {
            const v = localStorage.getItem(key);
            return v !== null ? JSON.parse(v) : def;
        } catch { return def; }
    },
    set: (key, val) => {
        try { localStorage.setItem(key, JSON.stringify(val)); return true; }
        catch { return false; }
    },
    remove: (key) => { try { localStorage.removeItem(key); } catch {} },
};

// ═══════════════════════════════════════
// API
// ═══════════════════════════════════════
const API = {
    _cache: {},

    async fetchJSON(url) {
        if (this._cache[url]) return this._cache[url];
        const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this._cache[url] = data;
        return data;
    },

    // Get all surahs list
    async getAllSurahs() {
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/surah`);
        return data.data; // array of surah objects
    },

    // Get surah with arabic text (uthmani script)
    async getSurahArabic(surahNum) {
        if (State.surahCache[surahNum]) return State.surahCache[surahNum];
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/surah/${surahNum}/quran-uthmani`);
        const ayahs = data.data.ayahs;
        State.surahCache[surahNum] = ayahs;
        return ayahs;
    },

    // Get surah English translation
    async getSurahTranslation(surahNum) {
        if (State.translationCache[surahNum]) return State.translationCache[surahNum];
        // en.sahih = Sahih International English translation
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/surah/${surahNum}/en.sahih`);
        const ayahs = data.data.ayahs;
        State.translationCache[surahNum] = ayahs;
        return ayahs;
    },

    // Search - using alquran.cloud search endpoint
    async search(query) {
        const encoded = encodeURIComponent(query);
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/search/${encoded}/all/ar`);
        return data.data?.matches || [];
    },

    // Search in English
    async searchEn(query) {
        const encoded = encodeURIComponent(query);
        const data = await this.fetchJSON(`${CONFIG.API_BASE}/search/${encoded}/all/en`);
        return data.data?.matches || [];
    },

    // Get audio URL for an ayah
    getAyahAudioUrl(surahNum, ayahNum, reciterId = 1) {
        const reciter = RECITERS[reciterId] || RECITERS[1];
        // Padded format: 001001 = Al-Fatiha verse 1
        const s = String(surahNum).padStart(3, '0');
        const a = String(ayahNum).padStart(3, '0');
        return `${CONFIG.AUDIO_CDN}/${reciter.audio}/${s}${a}.mp3`;
    },

    // Get full surah audio URL
    getSurahAudioUrl(surahNum, reciterId = 1) {
        const reciter = RECITERS[reciterId] || RECITERS[1];
        const s = String(surahNum).padStart(3, '0');
        return `${CONFIG.AUDIO_CDN}-surah/${reciter.audio}/${s}.mp3`;
    },
};

// ═══════════════════════════════════════
// DOM HELPERS
// ═══════════════════════════════════════
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

function showToast(msg, duration = 2500) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), duration);
}

function updateLoadingBar(pct, status = '') {
    const bar = $('loadingBar');
    const st = $('loadingStatus');
    if (bar) bar.style.width = pct + '%';
    if (st && status) st.textContent = status;
}

// ═══════════════════════════════════════
// NAVIGATION
// ═══════════════════════════════════════
function navigateTo(page, data = null) {
    // Hide all pages
    $$('.page').forEach(p => p.classList.remove('active'));

    // Show target
    const target = $(`${page}Page`);
    if (!target) return;
    target.classList.add('active');
    State.currentPage = page;

    // Update nav items
    $$('.nav-item, .bnb-item').forEach(item => {
        item.classList.toggle('active', item.dataset.page === page);
    });

    // Page specific setup
    switch (page) {
        case 'home': setupHomePage(); break;
        case 'surahs': setupSurahsPage(); break;
        case 'search': setupSearchPage(); break;
        case 'bookmarks': renderBookmarks(); break;
        case 'settings': setupSettingsPage(); break;
        case 'reading': setupReadingPage(data); break;
    }

    // Scroll to top
    window.scrollTo(0, 0);
}

// ═══════════════════════════════════════
// HOME PAGE
// ═══════════════════════════════════════
function setupHomePage() {
    renderDailyVerse();
    renderContinueCard();
    renderStats();
    renderQuickSurahs();
}

async function renderDailyVerse() {
    const card = $('dailyVerseCard');
    if (!card) return;

    // Pick a verse based on day of year
    const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400000);
    // Cycle through meaningful surahs
    const dailySurahs = [1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 18, 19, 20, 23, 24, 25, 29, 31, 32, 33, 36, 37, 39, 40, 41, 55, 56, 67, 76, 78, 112, 113, 114];
    const surahIdx = dayOfYear % dailySurahs.length;
    const surahNum = dailySurahs[surahIdx];

    try {
        const ayahs = await API.getSurahArabic(surahNum);
        const trans = await API.getSurahTranslation(surahNum);
        const surah = State.allSurahs.find(s => s.number === surahNum);

        // Pick a middle ayah
        const ayahIdx = Math.min(Math.floor(ayahs.length / 3), ayahs.length - 1);
        const ayah = ayahs[ayahIdx];
        const tranAyah = trans[ayahIdx];

        card.innerHTML = `
            <div class="dv-surah-info">
                <span class="dv-surah-name">${surah?.englishName || ''} • ${surah?.name || ''}</span>
                <span class="dv-ayah-num">آية ${ayah.numberInSurah}</span>
            </div>
            <div class="dv-text">${ayah.text}</div>
            <div class="dv-translation">${tranAyah?.text || ''}</div>
            <div class="dv-actions">
                <button class="dv-action-btn" onclick="navigateTo('reading', ${surahNum})">📖 اقرأ السورة</button>
                <button class="dv-action-btn" onclick="bookmarkAyah(${surahNum}, ${ayah.numberInSurah}, \`${ayah.text.replace(/`/g, '').substring(0, 80)}\`)">🔖 حفظ</button>
            </div>
        `;
    } catch (e) {
        card.innerHTML = `
            <div class="dv-surah-info">
                <span class="dv-surah-name">الفاتحة</span>
            </div>
            <div class="dv-text">بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ</div>
            <div class="dv-translation">In the name of Allah, the Entirely Merciful, the Especially Merciful.</div>
            <div class="dv-actions">
                <button class="dv-action-btn" onclick="navigateTo('reading', 1)">📖 اقرأ السورة</button>
            </div>
        `;
    }
}

function renderContinueCard() {
    const lastRead = Store.get('lastRead');
    const section = $('continueSection');
    const card = $('continueCard');
    if (!section || !card || !lastRead) return;

    const surah = State.allSurahs.find(s => s.number === lastRead.surahNum);
    if (!surah) return;

    section.style.display = 'block';
    const progress = Math.round((lastRead.ayahNum / surah.numberOfAyahs) * 100);

    card.innerHTML = `
        <div class="cc-surah">${surah.name} • ${surah.englishName}</div>
        <div class="cc-info">آخر قراءة: الآية ${lastRead.ayahNum} من ${surah.numberOfAyahs}</div>
        <div class="cc-progress">
            <div class="cc-progress-fill" style="width:${progress}%"></div>
        </div>
    `;
    card.onclick = () => navigateTo('reading', lastRead.surahNum);
}

function renderStats() {
    $('statStreak').textContent = State.stats.streak;
    $('statSessions').textContent = State.stats.sessions;
    $('statBookmarks').textContent = State.bookmarks.length;
}

function renderQuickSurahs() {
    const container = $('quickSurahs');
    if (!container) return;

    // Mix of famous short surahs + long ones
    const featured = [1, 2, 18, 36, 55, 67, 78, 112, 113, 114];
    const surahs = featured.map(n => State.allSurahs.find(s => s.number === n)).filter(Boolean);

    container.innerHTML = surahs.map(s => `
        <div class="qs-item" onclick="navigateTo('reading', ${s.number})">
            <div class="qs-num">${s.number}</div>
            <div class="qs-name">${s.name}</div>
            <div class="qs-ayahs">${s.numberOfAyahs} آية</div>
        </div>
    `).join('');
}

// ═══════════════════════════════════════
// SURAHS PAGE
// ═══════════════════════════════════════
let surahsFilter = 'all';

function setupSurahsPage() {
    renderSurahsGrid(State.allSurahs);

    // Search
    const searchEl = $('surahSearch');
    if (searchEl) {
        searchEl.value = '';
        searchEl.oninput = debounce(() => {
            filterAndRenderSurahs(searchEl.value.trim());
        }, 250);
    }

    // Filter tabs
    $$('.filter-tab').forEach(tab => {
        tab.onclick = () => {
            $$('.filter-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            surahsFilter = tab.dataset.filter;
            filterAndRenderSurahs($('surahSearch')?.value?.trim() || '');
        };
    });
}

function filterAndRenderSurahs(query) {
    let surahs = State.allSurahs;

    // Type filter
    if (surahsFilter !== 'all') {
        surahs = surahs.filter(s => s.revelationType === surahsFilter);
    }

    // Text filter
    if (query) {
        const q = query.toLowerCase();
        surahs = surahs.filter(s =>
            s.name.includes(query) ||
            s.englishName.toLowerCase().includes(q) ||
            s.englishNameTranslation.toLowerCase().includes(q) ||
            String(s.number) === q
        );
    }

    renderSurahsGrid(surahs);
}

function renderSurahsGrid(surahs) {
    const grid = $('surahsList');
    if (!grid) return;

    if (!surahs.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:3rem;color:var(--text2)">لا توجد نتائج</div>';
        return;
    }

    grid.innerHTML = surahs.map(s => `
        <div class="surah-card" onclick="navigateTo('reading', ${s.number})">
            <div class="sc-num">
                <span>${s.number}</span>
                <span class="sc-type-badge">${s.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}</span>
            </div>
            <div class="sc-name-ar">${s.name}</div>
            <div class="sc-name-en">${s.englishName}</div>
            <div class="sc-ayahs">${s.numberOfAyahs} آية</div>
        </div>
    `).join('');
}

// ═══════════════════════════════════════
// READING PAGE
// ═══════════════════════════════════════
async function setupReadingPage(surahNum) {
    if (!surahNum) surahNum = 1;
    surahNum = parseInt(surahNum);
    State.currentSurah = surahNum;

    const surah = State.allSurahs.find(s => s.number === surahNum);
    if (!surah) return;

    // Update header
    $('readingSurahName').textContent = `${surah.name} • ${surah.englishName}`;
    $('readingAyahCount').textContent = `${surah.numberOfAyahs} آية • ${surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية'}`;

    // Update nav buttons
    const prevBtns = [document.getElementById('prevSurahBtn'), document.getElementById('prevSurahBtn2')];
    const nextBtns = [document.getElementById('nextSurahBtn'), document.getElementById('nextSurahBtn2')];

    prevBtns.forEach(btn => { if (btn) { btn.disabled = surahNum <= 1; } });
    nextBtns.forEach(btn => { if (btn) { btn.disabled = surahNum >= 114; } });

    // Check bookmark state
    const isBookmarked = State.bookmarks.some(b => b.surahNum === surahNum && !b.ayahNum);
    const bkBtn = $('bookmarkSurahBtn');
    if (bkBtn) bkBtn.classList.toggle('active', isBookmarked);

    // Show loading
    const container = $('ayahsContainer');
    container.innerHTML = `
        <div class="reading-loader">
            <div class="loader-spinner"></div>
            <p>جاري تحميل سورة ${surah.name}...</p>
        </div>
    `;

    // Stop current audio
    stopAudio();
    $('audioStrip').style.display = 'none';

    // Save last read
    Store.set('lastRead', { surahNum, ayahNum: 1 });

    try {
        // Fetch arabic + translation in parallel
        const promises = [API.getSurahArabic(surahNum)];
        if (State.settings.translation === 'en') {
            promises.push(API.getSurahTranslation(surahNum));
        }

        const results = await Promise.all(promises);
        const ayahs = results[0];
        const translations = results[1] || [];

        State.currentSurahData = { surah, ayahs, translations };
        renderAyahs(surahNum, ayahs, translations, surah);

        // Update stats
        updateStats();
    } catch (err) {
        container.innerHTML = `
            <div style="text-align:center;padding:3rem;color:var(--text2)">
                <div style="font-size:2rem;margin-bottom:1rem">⚠️</div>
                <p>تعذّر تحميل السورة. تحقق من اتصالك بالإنترنت.</p>
                <button onclick="setupReadingPage(${surahNum})" style="margin-top:1rem;padding:0.5rem 1.5rem;background:var(--accent);color:#000;border-radius:8px;font-family:var(--font-ui)">إعادة المحاولة</button>
            </div>
        `;
        console.error('Error loading surah:', err);
    }
}

function renderAyahs(surahNum, ayahs, translations, surah) {
    const container = $('ayahsContainer');
    const showTranslation = State.settings.translation === 'en' && translations.length;
    const fontSize = State.settings.fontSize;
    const noTashkeel = State.settings.tashkeel === 'off';

    let html = '';

    // Bismillah banner (except surah 9 and 1 itself)
    if (surahNum !== 9) {
        html += `<div class="bismillah-banner">بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ</div>`;
    }

    ayahs.forEach((ayah, i) => {
        const isBookmarked = State.bookmarks.some(b => b.surahNum === surahNum && b.ayahNum === ayah.numberInSurah);
        const trans = translations[i];
        let text = ayah.text;

        // Remove tashkeel if requested
        if (noTashkeel) {
            text = removeTashkeel(text);
        }

        html += `
        <div class="ayah-item${isBookmarked ? ' bookmarked' : ''}" 
             id="ayah-${ayah.numberInSurah}"
             data-surah="${surahNum}" 
             data-ayah="${ayah.numberInSurah}"
             data-text="${escapeAttr(ayah.text)}"
             onclick="onAyahClick(event, this)">
            <div class="ayah-header">
                <div class="ayah-number">${ayah.numberInSurah}</div>
                <div class="ayah-surah-info">${surah.name} • ${surahNum}:${ayah.numberInSurah}</div>
            </div>
            <div class="ayah-text${noTashkeel ? ' no-tashkeel' : ''}" style="font-size:${fontSize}rem">${text}</div>
            ${showTranslation && trans ? `<div class="ayah-translation">${trans.text}</div>` : ''}
        </div>`;
    });

    container.innerHTML = html;

    // Scroll to last read position
    const lastRead = Store.get('lastRead');
    if (lastRead?.surahNum === surahNum && lastRead.ayahNum > 1) {
        const el = document.getElementById(`ayah-${lastRead.ayahNum}`);
        if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    }
}

function onAyahClick(event, el) {
    const surahNum = parseInt(el.dataset.surah);
    const ayahNum = parseInt(el.dataset.ayah);
    const text = el.dataset.text;

    // Select
    $$('.ayah-item').forEach(a => a.classList.remove('active'));
    el.classList.add('active');
    State.selectedAyah = { surahNum, ayahNum, text };

    // Save position
    Store.set('lastRead', { surahNum, ayahNum });

    // Show context menu
    showAyahMenu(event, surahNum, ayahNum, text);
}

function showAyahMenu(event, surahNum, ayahNum, text) {
    const menu = $('ayahMenu');
    if (!menu) return;

    menu.style.display = 'block';

    // Position near click
    const x = Math.min(event.clientX, window.innerWidth - 180);
    const y = Math.min(event.clientY, window.innerHeight - 200);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';

    $('menuBookmark').onclick = () => {
        bookmarkAyah(surahNum, ayahNum, text.substring(0, 100));
        closeAyahMenu();
    };

    $('menuShare').onclick = () => {
        shareAyah(surahNum, ayahNum, text);
        closeAyahMenu();
    };

    $('menuCopy').onclick = () => {
        copyText(text);
        closeAyahMenu();
    };

    $('menuClose').onclick = closeAyahMenu;
}

function closeAyahMenu() {
    const menu = $('ayahMenu');
    if (menu) menu.style.display = 'none';
}

// ═══════════════════════════════════════
// AUDIO PLAYER
// ═══════════════════════════════════════
function initAudio() {
    if (!State.audio.el) {
        State.audio.el = new Audio();
        State.audio.el.preload = 'auto';

        State.audio.el.addEventListener('ended', () => {
            if (State.audio.autoplay) {
                playNextAyah();
            } else {
                setPlayIcon(false);
            }
        });

        State.audio.el.addEventListener('timeupdate', () => {
            const fill = $('audioProgressFill');
            const time = $('audioTime');
            const el = State.audio.el;
            if (!el.duration || !fill) return;
            fill.style.width = (el.currentTime / el.duration * 100) + '%';
            if (time) time.textContent = formatTime(el.currentTime);
        });

        State.audio.el.addEventListener('play', () => setPlayIcon(true));
        State.audio.el.addEventListener('pause', () => setPlayIcon(false));
        State.audio.el.addEventListener('error', () => {
            showToast('تعذّر تشغيل الصوت');
            setPlayIcon(false);
        });
    }
}

function setPlayIcon(playing) {
    State.audio.playing = playing;
    const btn = $('audioPlayBtn');
    if (btn) {
        btn.textContent = playing ? '⏸' : '▶';
        btn.classList.toggle('playing', playing);
    }
}

function playAudioForSurah(surahNum) {
    initAudio();
    const strip = $('audioStrip');
    const reciter = RECITERS[State.settings.reciter] || RECITERS[1];

    $('audioReciterName').textContent = reciter.name;
    strip.style.display = 'flex';

    // Start from ayah 1
    playAyahAudio(surahNum, 1);
}

function playAyahAudio(surahNum, ayahNum) {
    initAudio();
    State.audio.surahNum = surahNum;
    State.audio.ayahNum = ayahNum;

    const url = API.getAyahAudioUrl(surahNum, ayahNum, State.settings.reciter);
    State.audio.el.src = url;
    State.audio.el.play().catch(() => showToast('تعذّر تشغيل الصوت'));

    // Highlight current ayah
    $$('.ayah-item').forEach(el => el.classList.remove('active'));
    const ayahEl = document.getElementById(`ayah-${ayahNum}`);
    if (ayahEl) {
        ayahEl.classList.add('active');
        ayahEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

function playNextAyah() {
    if (!State.currentSurahData || !State.audio.surahNum) return;
    const ayahs = State.currentSurahData.ayahs;
    const next = State.audio.ayahNum + 1;

    if (next <= ayahs.length) {
        playAyahAudio(State.audio.surahNum, next);
    } else {
        // Move to next surah
        if (State.audio.surahNum < 114) {
            navigateTo('reading', State.audio.surahNum + 1);
            setTimeout(() => playAudioForSurah(State.audio.surahNum + 1), 500);
        } else {
            setPlayIcon(false);
        }
    }
}

function playPrevAyah() {
    if (!State.audio.ayahNum) return;
    const prev = State.audio.ayahNum - 1;
    if (prev >= 1) {
        playAyahAudio(State.audio.surahNum, prev);
    }
}

function toggleAudio() {
    if (!State.audio.el?.src) {
        playAudioForSurah(State.currentSurah);
        return;
    }
    if (State.audio.playing) {
        State.audio.el.pause();
    } else {
        State.audio.el.play().catch(() => showToast('تعذّر تشغيل الصوت'));
    }
}

function stopAudio() {
    if (State.audio.el) {
        State.audio.el.pause();
        State.audio.el.src = '';
        State.audio.playing = false;
    }
}

// ═══════════════════════════════════════
// SEARCH PAGE
// ═══════════════════════════════════════
function setupSearchPage() {
    const input = $('mainSearchInput');
    const btn = $('searchBtn');
    if (!input) return;

    input.focus();

    const doSearch = async () => {
        const query = input.value.trim();
        if (!query) return;
        await performSearch(query);
    };

    input.onkeydown = (e) => { if (e.key === 'Enter') doSearch(); };
    if (btn) btn.onclick = doSearch;
}

async function performSearch(query) {
    const results = $('searchResults');
    if (!results) return;

    results.innerHTML = `<div class="search-loading"><div class="loader-spinner" style="margin:0 auto 1rem"></div>جاري البحث...</div>`;

    try {
        // Search in Arabic and English
        const [arResults, enResults] = await Promise.all([
            API.search(query).catch(() => []),
            API.searchEn(query).catch(() => []),
        ]);

        // Merge and deduplicate
        const seen = new Set();
        const merged = [...arResults, ...enResults].filter(r => {
            const key = `${r.surah?.number}-${r.numberInSurah}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        }).slice(0, 30);

        if (!merged.length) {
            results.innerHTML = `<div class="search-no-results">لم يتم العثور على نتائج لـ "${query}"</div>`;
            return;
        }

        results.innerHTML = merged.map(r => {
            const surahName = r.surah?.name || '';
            const surahNum = r.surah?.number || 1;
            const ayahNum = r.numberInSurah || 1;
            const textAr = r.text || '';

            return `
            <div class="search-result-card" onclick="navigateTo('reading', ${surahNum})">
                <div class="src-meta">${surahName} • ${surahNum}:${ayahNum}</div>
                <div class="src-text">${textAr}</div>
            </div>`;
        }).join('');

    } catch (err) {
        results.innerHTML = `<div class="search-no-results">حدث خطأ أثناء البحث. تحقق من اتصالك.</div>`;
        console.error('Search error:', err);
    }
}

// ═══════════════════════════════════════
// BOOKMARKS
// ═══════════════════════════════════════
function bookmarkAyah(surahNum, ayahNum, text) {
    const exists = State.bookmarks.findIndex(b => b.surahNum === surahNum && b.ayahNum === ayahNum);
    if (exists !== -1) {
        State.bookmarks.splice(exists, 1);
        showToast('تمت إزالة الآية من المحفوظات');
    } else {
        const surah = State.allSurahs.find(s => s.number === surahNum);
        State.bookmarks.unshift({
            surahNum,
            ayahNum,
            text: text || '',
            surahName: surah?.name || '',
            date: new Date().toLocaleDateString('ar-EG'),
        });
        // Keep max 200
        if (State.bookmarks.length > 200) State.bookmarks.pop();
        showToast('✅ تمت إضافة الآية للمحفوظات');
    }

    Store.set('bookmarks', State.bookmarks);
    renderStats();

    // Update bookmark icon in reading page
    const el = document.querySelector(`.ayah-item[data-surah="${surahNum}"][data-ayah="${ayahNum}"]`);
    if (el) {
        const isBookmarked = State.bookmarks.some(b => b.surahNum === surahNum && b.ayahNum === ayahNum);
        el.classList.toggle('bookmarked', isBookmarked);
    }
}

function renderBookmarks() {
    const list = $('bookmarksList');
    if (!list) return;

    if (!State.bookmarks.length) {
        list.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">🔖</div>
                <p>لا توجد محفوظات بعد</p>
                <small>اضغط على أي آية أثناء القراءة لإضافتها للمحفوظات</small>
            </div>`;
        return;
    }

    list.innerHTML = State.bookmarks.map((b, i) => `
        <div class="bookmark-card" onclick="navigateTo('reading', ${b.surahNum})">
            <div class="bk-icon">🔖</div>
            <div class="bk-content">
                <div class="bk-title">${b.surahName} • ${b.surahNum}:${b.ayahNum}</div>
                <div class="bk-preview">${b.text || 'انقر للقراءة'}</div>
                <div class="bk-date">${b.date}</div>
            </div>
            <button class="bk-remove" onclick="event.stopPropagation(); removeBookmark(${i})">✕</button>
        </div>
    `).join('');
}

function removeBookmark(index) {
    State.bookmarks.splice(index, 1);
    Store.set('bookmarks', State.bookmarks);
    renderBookmarks();
    renderStats();
    showToast('تمت الإزالة');
}

// ═══════════════════════════════════════
// SETTINGS
// ═══════════════════════════════════════
function setupSettingsPage() {
    const darkSwitch = $('darkModeSwitch');
    if (darkSwitch) {
        darkSwitch.checked = State.settings.theme === 'dark';
        darkSwitch.onchange = () => {
            State.settings.theme = darkSwitch.checked ? 'dark' : 'light';
            applyTheme();
            saveSettings();
        };
    }

    const reciterSel = $('reciterSelect');
    if (reciterSel) {
        reciterSel.value = State.settings.reciter;
        reciterSel.onchange = () => {
            State.settings.reciter = parseInt(reciterSel.value);
            saveSettings();
            showToast('✅ تم تغيير القارئ');
        };
    }

    const exportBtn = $('exportDataBtn');
    if (exportBtn) {
        exportBtn.onclick = exportData;
    }

    const clearBtn = $('clearDataBtn');
    if (clearBtn) {
        clearBtn.onclick = () => {
            if (confirm('هل أنت متأكد من حذف جميع البيانات؟')) {
                localStorage.clear();
                State.bookmarks = [];
                State.stats = { sessions: 0, streak: 0, lastDate: null };
                showToast('✅ تم مسح جميع البيانات');
                location.reload();
            }
        };
    }
}

function applyTheme() {
    document.body.dataset.theme = State.settings.theme;
    const icon = $('themeIcon');
    const label = $('themeLabel');
    if (icon) icon.textContent = State.settings.theme === 'dark' ? '☀️' : '🌙';
    if (label) label.textContent = State.settings.theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي';
}

function saveSettings() {
    Store.set('settings', State.settings);
}

function exportData() {
    const data = {
        bookmarks: State.bookmarks,
        stats: State.stats,
        settings: State.settings,
        exportDate: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quran-data-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('✅ تم تصدير البيانات');
}

// ═══════════════════════════════════════
// READING SETTINGS
// ═══════════════════════════════════════
function setupReadingSettings() {
    const panel = $('readingSettingsPanel');
    const btn = $('readingSettingsBtn');
    if (!btn || !panel) return;

    btn.onclick = () => {
        const isOpen = panel.style.display !== 'none';
        panel.style.display = isOpen ? 'none' : 'block';
        btn.classList.toggle('active', !isOpen);
    };

    // Font size buttons
    $$('[data-size]').forEach(el => {
        el.onclick = () => {
            $$('[data-size]').forEach(b => b.classList.remove('active'));
            el.classList.add('active');
            State.settings.fontSize = parseFloat(el.dataset.size);
            saveSettings();
            // Update live
            $$('.ayah-text').forEach(a => a.style.fontSize = State.settings.fontSize + 'rem');
        };
    });

    // Translation buttons
    $$('[data-trans]').forEach(el => {
        el.onclick = async () => {
            $$('[data-trans]').forEach(b => b.classList.remove('active'));
            el.classList.add('active');
            State.settings.translation = el.dataset.trans;
            saveSettings();
            // Re-render
            if (State.currentSurah) {
                await setupReadingPage(State.currentSurah);
            }
        };
    });

    // Tashkeel buttons
    $$('[data-tashkeel]').forEach(el => {
        el.onclick = async () => {
            $$('[data-tashkeel]').forEach(b => b.classList.remove('active'));
            el.classList.add('active');
            State.settings.tashkeel = el.dataset.tashkeel;
            saveSettings();
            if (State.currentSurah) {
                await setupReadingPage(State.currentSurah);
            }
        };
    });

    // Restore active states
    $$('[data-size]').forEach(el => el.classList.toggle('active', parseFloat(el.dataset.size) === State.settings.fontSize));
    $$('[data-trans]').forEach(el => el.classList.toggle('active', el.dataset.trans === State.settings.translation));
    $$('[data-tashkeel]').forEach(el => el.classList.toggle('active', el.dataset.tashkeel === State.settings.tashkeel));
}

// ═══════════════════════════════════════
// STATS
// ═══════════════════════════════════════
function updateStats() {
    const today = new Date().toDateString();
    if (State.stats.lastDate !== today) {
        State.stats.sessions++;
        if (State.stats.lastDate === new Date(Date.now() - 86400000).toDateString()) {
            State.stats.streak++;
        } else if (State.stats.lastDate !== today) {
            State.stats.streak = 1;
        }
        State.stats.lastDate = today;
        Store.set('stats', State.stats);
    }
}

// ═══════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════
function debounce(fn, delay) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), delay); };
}

function formatTime(secs) {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function escapeAttr(str) {
    return (str || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function removeTashkeel(text) {
    return text.replace(/[\u064B-\u065F\u0670\u0617-\u061A\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED]/g, '');
}

function copyText(text) {
    if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => showToast('✅ تم النسخ'));
    } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('✅ تم النسخ');
    }
}

function shareAyah(surahNum, ayahNum, text) {
    const surah = State.allSurahs.find(s => s.number === surahNum);
    const shareText = `${text}\n\n— ${surah?.name || ''} (${surahNum}:${ayahNum})\nالقرآن الكريم`;
    if (navigator.share) {
        navigator.share({ text: shareText }).catch(() => copyText(shareText));
    } else {
        copyText(shareText);
    }
}

// ═══════════════════════════════════════
// ONLINE/OFFLINE STATUS
// ═══════════════════════════════════════
function updateOnlineStatus() {
    const dot = $('onlineStatus');
    if (!dot) return;
    if (navigator.onLine) {
        dot.className = 'online-dot online';
        dot.title = 'متصل بالإنترنت';
    } else {
        dot.className = 'online-dot offline';
        dot.title = 'غير متصل - البيانات المحفوظة فقط';
        showToast('⚠️ غير متصل بالإنترنت');
    }
}

// ═══════════════════════════════════════
// EVENT LISTENERS
// ═══════════════════════════════════════
function setupEventListeners() {
    // Sidebar toggle
    const menuToggle = $('menuToggle');
    const sidebar = $('sidebar');
    const overlay = $('sidebarOverlay');

    if (menuToggle) {
        menuToggle.onclick = () => {
            sidebar.classList.toggle('open');
            overlay.classList.toggle('show');
            menuToggle.classList.toggle('open');
        };
    }
    if (overlay) {
        overlay.onclick = () => {
            sidebar.classList.remove('open');
            overlay.classList.remove('show');
            menuToggle?.classList.remove('open');
        };
    }

    // Navigation (sidebar + bottom nav)
    $$('.nav-item, .bnb-item').forEach(item => {
        item.onclick = (e) => {
            e.preventDefault();
            const page = item.dataset.page;
            if (page) {
                navigateTo(page);
                sidebar.classList.remove('open');
                overlay.classList.remove('show');
                menuToggle?.classList.remove('open');
            }
        };
    });

    // Back button
    $('backBtn')?.addEventListener('click', () => navigateTo('surahs'));

    // Surah navigation buttons
    ['prevSurahBtn', 'prevSurahBtn2'].forEach(id => {
        $(id)?.addEventListener('click', () => {
            if (State.currentSurah > 1) navigateTo('reading', State.currentSurah - 1);
        });
    });
    ['nextSurahBtn', 'nextSurahBtn2'].forEach(id => {
        $(id)?.addEventListener('click', () => {
            if (State.currentSurah < 114) navigateTo('reading', State.currentSurah + 1);
        });
    });

    // Play audio button
    $('playAudioBtn')?.addEventListener('click', () => {
        const strip = $('audioStrip');
        if (strip.style.display === 'none' || strip.style.display === '') {
            strip.style.display = 'flex';
            playAudioForSurah(State.currentSurah);
        } else {
            toggleAudio();
        }
    });

    // Audio controls
    $('audioPlayBtn')?.addEventListener('click', toggleAudio);
    $('audioPrevBtn')?.addEventListener('click', playPrevAyah);
    $('audioNextBtn')?.addEventListener('click', playNextAyah);
    $('audioCloseBtn')?.addEventListener('click', () => {
        stopAudio();
        $('audioStrip').style.display = 'none';
    });

    // Audio progress bar click
    $('audioProgressBar')?.addEventListener('click', (e) => {
        if (!State.audio.el?.duration) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const pct = (e.clientX - rect.left) / rect.width;
        State.audio.el.currentTime = pct * State.audio.el.duration;
    });

    // Bookmark surah button
    $('bookmarkSurahBtn')?.addEventListener('click', () => {
        if (!State.currentSurah) return;
        const surah = State.allSurahs.find(s => s.number === State.currentSurah);
        bookmarkAyah(State.currentSurah, 0, surah?.name || '');
        $('bookmarkSurahBtn').classList.toggle('active',
            State.bookmarks.some(b => b.surahNum === State.currentSurah && b.ayahNum === 0)
        );
    });

    // Clear bookmarks
    $('clearBookmarksBtn')?.addEventListener('click', () => {
        if (confirm('هل تريد مسح جميع المحفوظات؟')) {
            State.bookmarks = [];
            Store.set('bookmarks', []);
            renderBookmarks();
            renderStats();
            showToast('✅ تم مسح المحفوظات');
        }
    });

    // Theme toggle button (sidebar)
    $('themeToggleBtn')?.addEventListener('click', () => {
        State.settings.theme = State.settings.theme === 'dark' ? 'light' : 'dark';
        applyTheme();
        saveSettings();
    });

    // Close ayah menu on outside click
    document.addEventListener('click', (e) => {
        const menu = $('ayahMenu');
        if (menu && menu.style.display !== 'none' && !menu.contains(e.target)) {
            closeAyahMenu();
        }
    });

    // Online/offline
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAyahMenu();
        if (e.key === 'ArrowLeft' && State.currentPage === 'reading' && State.currentSurah < 114) {
            navigateTo('reading', State.currentSurah + 1);
        }
        if (e.key === 'ArrowRight' && State.currentPage === 'reading' && State.currentSurah > 1) {
            navigateTo('reading', State.currentSurah - 1);
        }
    });
}

// ═══════════════════════════════════════
// INIT
// ═══════════════════════════════════════
async function init() {
    updateLoadingBar(10, 'تهيئة التطبيق...');

    // Load saved state
    const saved = Store.get('settings');
    if (saved) Object.assign(State.settings, saved);
    State.bookmarks = Store.get('bookmarks', []);
    State.stats = Store.get('stats', { sessions: 0, streak: 0, lastDate: null });

    // Apply theme
    applyTheme();

    updateLoadingBar(30, 'تحميل قائمة السور...');

    try {
        State.allSurahs = await API.getAllSurahs();
        updateLoadingBar(70, 'تجهيز الواجهة...');
    } catch (err) {
        console.error('Failed to load surahs:', err);
        updateLoadingBar(70, 'خطأ في تحميل البيانات...');
        // Use fallback data
        State.allSurahs = FALLBACK_SURAHS;
    }

    setupEventListeners();
    setupReadingSettings();

    updateLoadingBar(100, 'جاهز!');

    // Show app
    await new Promise(r => setTimeout(r, 500));
    $('loadingScreen').classList.add('hide');
    $('app').style.display = 'flex';

    // Start home
    navigateTo('home');
    updateOnlineStatus();

    // Check for last URL surah param
    const urlParams = new URLSearchParams(location.search);
    const surahParam = urlParams.get('surah');
    if (surahParam) {
        setTimeout(() => navigateTo('reading', parseInt(surahParam)), 300);
    }
}

// Fallback surah list (minimal) in case API fails
const FALLBACK_SURAHS = [
    { number: 1, name: 'الفاتحة', englishName: 'Al-Fatiha', englishNameTranslation: 'The Opening', numberOfAyahs: 7, revelationType: 'Meccan' },
    { number: 2, name: 'البقرة', englishName: 'Al-Baqarah', englishNameTranslation: 'The Cow', numberOfAyahs: 286, revelationType: 'Medinan' },
    { number: 3, name: 'آل عمران', englishName: "Ali 'Imran", englishNameTranslation: 'Family of Imran', numberOfAyahs: 200, revelationType: 'Medinan' },
    { number: 4, name: 'النساء', englishName: 'An-Nisa', englishNameTranslation: 'The Women', numberOfAyahs: 176, revelationType: 'Medinan' },
    { number: 5, name: 'المائدة', englishName: 'Al-Maidah', englishNameTranslation: 'The Table Spread', numberOfAyahs: 120, revelationType: 'Medinan' },
    { number: 36, name: 'يس', englishName: 'Ya-Sin', englishNameTranslation: 'Ya Sin', numberOfAyahs: 83, revelationType: 'Meccan' },
    { number: 55, name: 'الرحمن', englishName: 'Ar-Rahman', englishNameTranslation: 'The Beneficent', numberOfAyahs: 78, revelationType: 'Medinan' },
    { number: 67, name: 'الملك', englishName: 'Al-Mulk', englishNameTranslation: 'The Sovereignty', numberOfAyahs: 30, revelationType: 'Meccan' },
    { number: 112, name: 'الإخلاص', englishName: 'Al-Ikhlas', englishNameTranslation: 'The Sincerity', numberOfAyahs: 4, revelationType: 'Meccan' },
    { number: 113, name: 'الفلق', englishName: 'Al-Falaq', englishNameTranslation: 'The Daybreak', numberOfAyahs: 5, revelationType: 'Meccan' },
    { number: 114, name: 'الناس', englishName: 'An-Nas', englishNameTranslation: 'Mankind', numberOfAyahs: 6, revelationType: 'Meccan' },
];

// Start
document.addEventListener('DOMContentLoaded', init);

// Expose for HTML onclick attributes
window.navigateTo = navigateTo;
window.bookmarkAyah = bookmarkAyah;
window.removeBookmark = removeBookmark;
window.closeAyahMenu = closeAyahMenu;