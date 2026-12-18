// =========================================================================
// Local-Cast Module: Themes & Background Patterns (js/themes.js)
// Extracted from app.js. This is a classic shared-scope script: load it
// before app.js. It uses the same global bindings as app.js and plugins.js.
// =========================================================================
// --- THEMING ENGINE ---
const themes = {
    cyberpunk: {
        '--bg-dark': '#080D16',
        '--bg-secondary': '#0E1624',
        '--bg-card': 'rgba(19, 30, 47, 0.88)',
        '--bg-card-hover': 'rgba(25, 39, 61, 0.95)',
        '--bg-surface': 'rgba(14, 22, 36, 0.8)',
        '--border-card': 'rgba(0, 217, 255, 0.18)',
        '--border-color': 'rgba(156, 175, 197, 0.14)',
        '--text-main': '#F1F5F9',
        '--text-muted': '#9CAFC5',
        '--neon-blue': '#00D9FF',
        '--neon-green': '#35E69B',
        '--neon-purple': '#A78BFA',
        '--neon-yellow': '#FFB454',
        '--neon-red': '#FF6178',
        '--border-glow': 'rgba(0, 217, 255, 0.22)'
    },
    light: {
        '--bg-dark': '#F4F7FB',
        '--bg-secondary': '#E9EFF7',
        '--bg-card': 'rgba(255, 255, 255, 0.94)',
        '--bg-card-hover': 'rgba(241, 245, 249, 0.98)',
        '--bg-surface': 'rgba(248, 250, 252, 0.96)',
        '--border-card': 'rgba(2, 132, 199, 0.2)',
        '--border-color': 'rgba(15, 23, 42, 0.12)',
        '--text-main': '#0F172A',
        '--text-muted': '#475569',
        '--neon-blue': '#0284C7',
        '--neon-green': '#059669',
        '--neon-purple': '#7C3AED',
        '--neon-yellow': '#D97706',
        '--neon-red': '#DC2626',
        '--border-glow': 'rgba(2, 132, 199, 0.18)'
    },
    synthwave: {
        '--bg-dark': '#07090e',
        '--bg-secondary': '#0E1624',
        '--bg-card': 'rgba(15, 23, 42, 0.72)',
        '--bg-card-hover': 'rgba(30, 41, 59, 0.85)',
        '--bg-surface': 'rgba(10, 13, 22, 0.6)',
        '--border-card': 'rgba(57, 255, 20, 0.16)',
        '--border-color': 'rgba(255, 255, 255, 0.08)',
        '--text-main': '#f8fafc',
        '--text-muted': '#94a3b8',
        '--neon-blue': '#00f0ff',
        '--neon-green': '#39ff14',
        '--neon-purple': '#b026ff',
        '--neon-yellow': '#fcee0a',
        '--neon-red': '#ff0055',
        '--border-glow': 'rgba(0, 240, 255, 0.2)'
    },
    matrix: {
        '--bg-dark': '#000000',
        '--bg-secondary': '#001000',
        '--bg-card': 'rgba(0, 17, 0, 0.78)',
        '--bg-card-hover': 'rgba(0, 34, 0, 0.88)',
        '--bg-surface': 'rgba(0, 14, 0, 0.7)',
        '--border-card': 'rgba(57, 255, 20, 0.25)',
        '--border-color': 'rgba(57, 255, 20, 0.16)',
        '--text-main': '#39ff14',
        '--text-muted': '#1b8a06',
        '--neon-blue': '#39ff14',
        '--neon-green': '#39ff14',
        '--neon-purple': '#39ff14',
        '--neon-yellow': '#a3ff12',
        '--neon-red': '#ff0055',
        '--border-glow': 'rgba(57, 255, 20, 0.2)'
    },
    nightcity: {
        '--bg-dark': '#0f0f1a',
        '--bg-secondary': '#181024',
        '--bg-card': 'rgba(26, 11, 28, 0.78)',
        '--bg-card-hover': 'rgba(42, 17, 44, 0.88)',
        '--bg-surface': 'rgba(20, 9, 24, 0.7)',
        '--border-card': 'rgba(252, 226, 5, 0.22)',
        '--border-color': 'rgba(255, 255, 255, 0.1)',
        '--text-main': '#e2e8f0',
        '--text-muted': '#94a3b8',
        '--neon-blue': '#fce205',
        '--neon-green': '#00f0ff',
        '--neon-purple': '#c084fc',
        '--neon-yellow': '#fce205',
        '--neon-red': '#ff00ff',
        '--border-glow': 'rgba(255, 0, 255, 0.2)'
    },
    bloodmoon: {
        '--bg-dark': '#050000',
        '--bg-secondary': '#140000',
        '--bg-card': 'rgba(26, 0, 0, 0.78)',
        '--bg-card-hover': 'rgba(51, 0, 0, 0.88)',
        '--bg-surface': 'rgba(20, 0, 0, 0.7)',
        '--border-card': 'rgba(255, 0, 60, 0.25)',
        '--border-color': 'rgba(255, 0, 60, 0.16)',
        '--text-main': '#ffcccc',
        '--text-muted': '#cc6666',
        '--neon-blue': '#ff003c',
        '--neon-green': '#ff003c',
        '--neon-purple': '#ff5c8a',
        '--neon-yellow': '#ff9e00',
        '--neon-red': '#ff003c',
        '--border-glow': 'rgba(255, 0, 60, 0.2)'
    }
};

function applyTheme(themeName) {
    const theme = themes[themeName] || themes.cyberpunk;
    const resolved = themes[themeName] ? themeName : 'cyberpunk';
    for (const [key, value] of Object.entries(theme)) {
        document.documentElement.style.setProperty(key, value);
    }
    document.body.classList.toggle('theme-light', resolved === 'light');
    localStorage.setItem('localcast_theme', resolved);
    // Keep the Settings store in sync so the Settings modal and mode switches
    // do not revert the theme chosen from the Appearance modal.
    if (window.LocalCastSettings && window.LocalCastSettings.get('theme') !== resolved) {
        window.LocalCastSettings.set({ theme: resolved });
    }
}

const savedTheme = localStorage.getItem('localcast_theme') || 'cyberpunk';
applyTheme(savedTheme);

const btnThemeToggle = document.getElementById('btn-theme-toggle');
const themeModal = document.getElementById('theme-modal');
const btnCloseTheme = document.getElementById('btn-close-theme');

if (btnThemeToggle) {
    btnThemeToggle.addEventListener('click', () => {
        themeModal.classList.remove('hidden');
    });
}
if (btnCloseTheme) {
    btnCloseTheme.addEventListener('click', () => {
        themeModal.classList.add('hidden');
    });
}
document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        applyTheme(e.currentTarget.dataset.theme || btn.dataset.theme);
        themeModal.classList.add('hidden');
    });
});
if (themeModal) {
    themeModal.addEventListener('click', (e) => {
        if (e.target === themeModal) themeModal.classList.add('hidden');
    });
}

const backgrounds = {
    'default': 'linear-gradient(0deg, transparent 24%, var(--border-glow) 25%, var(--border-glow) 26%, transparent 27%, transparent 74%, var(--border-glow) 75%, var(--border-glow) 76%, transparent 77%, transparent), linear-gradient(90deg, transparent 24%, var(--border-glow) 25%, var(--border-glow) 26%, transparent 27%, transparent 74%, var(--border-glow) 75%, var(--border-glow) 76%, transparent 77%, transparent)',
    'circuit': 'repeating-linear-gradient(45deg, var(--border-glow) 0, var(--border-glow) 1px, transparent 1px, transparent 20px), repeating-linear-gradient(-45deg, var(--border-glow) 0, var(--border-glow) 1px, transparent 1px, transparent 20px)',
    'dots': 'radial-gradient(var(--border-glow) 1px, transparent 1px)',
    'none': 'none'
};

function applyBackground(bgName) {
    const bg = backgrounds[bgName];
    if (bg !== undefined) {
        if (bgName === 'dots') {
            document.body.style.backgroundImage = bg;
            document.body.style.backgroundSize = '20px 20px';
        } else if (bgName === 'default') {
            document.body.style.backgroundImage = bg;
            document.body.style.backgroundSize = '50px 50px, 50px 50px';
        } else {
            document.body.style.backgroundImage = bg;
            document.body.style.backgroundSize = 'auto';
        }
        localStorage.setItem('localcast_bg', bgName);
    }
}

const savedBg = localStorage.getItem('localcast_bg') || 'default';
applyBackground(savedBg);

document.querySelectorAll('.bg-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        applyBackground(e.target.dataset.bg);
        themeModal.classList.add('hidden');
    });
});
