// State variables
let dates = [];
let photos = [];
let currentIndex = -1;
let isPlaying = false;
let playbackSpeed = 10; // fps
let isLooping = true;
let selectedDates = new Set();
let playbackTimer = null;
const preloadCache = new Map();
let preloadQueue = [];
let isPreloadingBackground = false;

// Git Sync & Auto-Pull State
const GIT_PULL_INTERVAL_SECONDS = 120; // 2 minutes
let pullCountdownSeconds = GIT_PULL_INTERVAL_SECONDS;
let pullTargetTimestamp = Date.now() + GIT_PULL_INTERVAL_SECONDS * 1000;
let countdownTimerId = null;
let isPullingGit = false;
let syncToastTimeoutId = null;
let syncBadgeResetTimeoutId = null;

// Timezone State
let useUtc = false; // Default: use browser's timezone as requested
let browserTzInfo = null;

// Timezone and Timestamp Handling
function initTimezone() {
    browserTzInfo = getBrowserTimezoneInfo();
    const stored = localStorage.getItem('iarcamera_use_utc');
    if (stored === 'true') {
        useUtc = true;
    } else {
        useUtc = false;
    }
    updateTimezoneUI();
}

function getBrowserTimezoneInfo() {
    let iana = '';
    let shortName = '';

    try {
        iana = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) {}

    try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(new Date());
        shortName = parts.find(p => p.type === 'timeZoneName')?.value || '';
    } catch (e) {}

    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const absMin = Math.abs(offsetMin);
    const offsetHours = Math.floor(absMin / 60);
    const offsetRemMins = absMin % 60;
    const offsetStr = offsetRemMins === 0
        ? `UTC${sign}${offsetHours}`
        : `UTC${sign}${offsetHours}:${String(offsetRemMins).padStart(2, '0')}`;

    if (!shortName) {
        shortName = offsetStr;
    }

    const description = iana ? `${iana} (${shortName})` : shortName;

    return {
        iana,
        short: shortName,
        offsetStr,
        description
    };
}

function getPhotoTzAbbr(d) {
    if (!d) return browserTzInfo?.short || 'Local';
    try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d);
        const tz = parts.find(p => p.type === 'timeZoneName')?.value;
        if (tz) return tz;
    } catch (e) {}

    const offsetMin = -d.getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const absMin = Math.abs(offsetMin);
    const offsetHours = Math.floor(absMin / 60);
    const offsetRemMins = absMin % 60;
    return offsetRemMins === 0
        ? `UTC${sign}${offsetHours}`
        : `UTC${sign}${offsetHours}:${String(offsetRemMins).padStart(2, '0')}`;
}

function getPhotoDate(photo) {
    if (!photo) return null;
    if (photo._utcDate) return photo._utcDate;

    // Parse from filename: YYYY-MM-DD_HH-mm-ss
    if (photo.filename) {
        const m = photo.filename.match(/^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})/);
        if (m) {
            const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
            if (!isNaN(d.getTime())) {
                photo._utcDate = d;
                return d;
            }
        }
    }

    // Parse from time string: YYYY-MM-DD HH:mm:ss
    if (photo.time) {
        const m = photo.time.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
        if (m) {
            const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
            if (!isNaN(d.getTime())) {
                photo._utcDate = d;
                return d;
            }
        }
    }

    return null;
}

function enrichPhotos(photoList) {
    if (!browserTzInfo) browserTzInfo = getBrowserTimezoneInfo();

    for (const photo of photoList) {
        const d = getPhotoDate(photo);
        if (!d) {
            const parts = (photo.time || '').split(' ');
            photo.displayTime = parts[1] || '--:--:--';
            photo.displayTimeShort = photo.displayTime.substring(0, 5);
            photo.displayDate = parts[0] || photo.date || '----------';
            photo.displayDateHeader = photo.date || '';
            photo.displayTzAbbr = useUtc ? 'UTC' : browserTzInfo.short;
            continue;
        }

        if (useUtc) {
            const uH = String(d.getUTCHours()).padStart(2, '0');
            const uM = String(d.getUTCMinutes()).padStart(2, '0');
            const uS = String(d.getUTCSeconds()).padStart(2, '0');
            photo.displayTime = `${uH}:${uM}:${uS}`;
            photo.displayTimeShort = `${uH}:${uM}`;

            const uYear = d.getUTCFullYear();
            const uMonth = String(d.getUTCMonth() + 1).padStart(2, '0');
            const uDay = String(d.getUTCDate()).padStart(2, '0');
            photo.displayDate = `${uYear}-${uMonth}-${uDay}`;

            try {
                photo.displayDateHeader = d.toLocaleDateString('en-US', {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    timeZone: 'UTC'
                });
            } catch (e) {
                photo.displayDateHeader = photo.displayDate;
            }

            photo.displayTzAbbr = 'UTC';
        } else {
            const lH = String(d.getHours()).padStart(2, '0');
            const lM = String(d.getMinutes()).padStart(2, '0');
            const lS = String(d.getSeconds()).padStart(2, '0');
            photo.displayTime = `${lH}:${lM}:${lS}`;
            photo.displayTimeShort = `${lH}:${lM}`;

            const lYear = d.getFullYear();
            const lMonth = String(d.getMonth() + 1).padStart(2, '0');
            const lDay = String(d.getDate()).padStart(2, '0');
            photo.displayDate = `${lYear}-${lMonth}-${lDay}`;

            try {
                photo.displayDateHeader = d.toLocaleDateString('en-US', {
                    weekday: 'long',
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric'
                });
            } catch (e) {
                photo.displayDateHeader = photo.displayDate;
            }

            photo.displayTzAbbr = getPhotoTzAbbr(d);
        }
    }
}

function updateTimezoneUI() {
    if (!browserTzInfo) browserTzInfo = getBrowserTimezoneInfo();

    const tzBadgeVal = document.getElementById('txt-tz-val');
    const tzBadge = document.getElementById('badge-tz');

    if (useUtc) {
        if (tzBadgeVal) tzBadgeVal.textContent = 'UTC';
        if (tzBadge) tzBadge.title = 'Active: UTC. Click or press T to switch to Browser Timezone.';
    } else {
        if (tzBadgeVal) tzBadgeVal.textContent = browserTzInfo.short;
        if (tzBadge) tzBadge.title = `Active: Browser Timezone (${browserTzInfo.description}). Click or press T to switch to UTC.`;
    }

    const hudTz = document.getElementById('txt-hud-tz');
    if (hudTz) {
        hudTz.title = useUtc ? 'Active: UTC. Click to toggle.' : `Active: Browser Timezone (${browserTzInfo.description}). Click to toggle.`;
    }
}

function toggleTimezone() {
    useUtc = !useUtc;
    localStorage.setItem('iarcamera_use_utc', useUtc ? 'true' : 'false');

    if (photos.length > 0) {
        enrichPhotos(photos);
        updateFrame(currentIndex);
        buildTimelineTicks();
    }

    updateTimezoneUI();
    showSyncToast(`Timezone switched to ${useUtc ? 'UTC' : 'Browser (' + browserTzInfo.description + ')'}`, 'info');
}

// Zoom and Pan State
let scale = 1;
let panX = 0;
let panY = 0;
let isDragging = false;
let startX = 0;
let startY = 0;

// DOM Elements
let viewport, imageContainer, slider, tooltip;
let activeImgEl = null;
let bufferImgEl = null;
let currentLoadId = 0;

// Initialization
document.addEventListener('DOMContentLoaded', () => {
    viewport = document.getElementById('viewer-viewport');
    imageContainer = document.getElementById('image-container');
    slider = document.getElementById('slider-timeline');
    tooltip = document.getElementById('timeline-tooltip');

    activeImgEl = document.getElementById('img-active');
    bufferImgEl = document.getElementById('img-buffer');

    init();
});

async function init() {
    initTimezone();
    setupControls();
    setupZoomPan();
    setupGitSync();
    
    // Fetch dates first
    await fetchDates();
    
    // Apply default preset: Last 3 Days
    if (dates.length > 0) {
        applyPreset('3');
    } else {
        document.getElementById('txt-current-date').textContent = "No camera photos found";
        document.getElementById('txt-hud-time').textContent = "--:--:--";
        document.getElementById('txt-hud-date').textContent = "----------";
        const hudTz = document.getElementById('txt-hud-tz');
        if (hudTz) hudTz.textContent = '';
    }
}

// Fetch available dates from API
async function fetchDates() {
    try {
        const response = await fetch('/api/dates');
        dates = await response.json();
        renderDatesList();
    } catch (e) {
        console.error("Failed to fetch dates", e);
    }
}

// Fetch photos for selected dates
async function fetchPhotos(params = {}) {
    showLoadingSpinner(true);
    let url = '/api/photos';
    const queryParts = [];
    
    if (params.dates && params.dates.length > 0) {
        queryParts.push(`dates=${encodeURIComponent(params.dates.join(','))}`);
    } else if (params.days) {
        queryParts.push(`days=${params.days}`);
    }
    
    if (queryParts.length > 0) {
        url += '?' + queryParts.join('&');
    }
    
    try {
        const response = await fetch(url);
        photos = await response.json();
        enrichPhotos(photos);
        
        // Update timeline range
        slider.min = 0;
        slider.max = Math.max(0, photos.length - 1);
        
        if (photos.length > 0) {
            // Go to the last frame by default so they see the latest image!
            currentIndex = photos.length - 1;
            updateFrame(currentIndex);
            
            // Build timeline ticks
            buildTimelineTicks();
            
            // Start background preloading
            startBackgroundPreload();
        } else {
            // Handle no photos
            document.getElementById('txt-current-date').textContent = "No photos selected";
            document.getElementById('txt-hud-time').textContent = "--:--:--";
            document.getElementById('txt-hud-date').textContent = "----------";
            const hudTz = document.getElementById('txt-hud-tz');
            if (hudTz) hudTz.textContent = '';
            document.getElementById('txt-current-filename').textContent = "";
            document.getElementById('txt-frame-index').textContent = "0 / 0";
            document.getElementById('img-active').removeAttribute('src');
            document.getElementById('img-buffer').removeAttribute('src');
        }
    } catch (e) {
        console.error("Failed to fetch photos", e);
    } finally {
        showLoadingSpinner(false);
    }
}

// Render dates list in sidebar
function renderDatesList() {
    const container = document.getElementById('date-list');
    container.innerHTML = '';
    
    if (dates.length === 0) {
        container.innerHTML = '<div class="loading-mini">No dates found</div>';
        return;
    }
    
    dates.forEach(item => {
        const div = document.createElement('div');
        div.className = 'date-item';
        
        const isChecked = selectedDates.has(item.date);
        
        div.innerHTML = `
            <div class="date-item-left">
                <input type="checkbox" id="chk-${item.date}" data-date="${item.date}" ${isChecked ? 'checked' : ''}>
                <label for="chk-${item.date}" class="date-label">${item.date}</label>
            </div>
            <span class="date-count">${item.count}</span>
        `;
        
        // Checkbox event
        const checkbox = div.querySelector('input');
        checkbox.addEventListener('change', (e) => {
            if (e.target.checked) {
                selectedDates.add(item.date);
            } else {
                selectedDates.delete(item.date);
            }
            
            // Remove active state from presets
            deactivatePresets();
            
            // Reload photos
            loadSelectedPhotos();
        });
        
        // Click row toggles checkbox
        div.addEventListener('click', (e) => {
            if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'LABEL') {
                checkbox.checked = !checkbox.checked;
                checkbox.dispatchEvent(new Event('change'));
            }
        });
        
        container.appendChild(div);
    });
}

// Apply quick filters
function applyPreset(days) {
    deactivatePresets();
    
    // Find preset button
    const btn = document.querySelector(`.preset-btn[data-preset="${days}"]`);
    if (btn) btn.classList.add('active');
    
    selectedDates.clear();
    
    if (days === 'all') {
        dates.forEach(d => selectedDates.add(d.date));
    } else {
        const num = parseInt(days);
        const targetDates = dates.slice(0, num);
        targetDates.forEach(d => selectedDates.add(d.date));
    }
    
    // Update checkboxes
    dates.forEach(item => {
        const chk = document.getElementById(`chk-${item.date}`);
        if (chk) {
            chk.checked = selectedDates.has(item.date);
        }
    });
    
    loadSelectedPhotos();
}

function deactivatePresets() {
    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.classList.remove('active');
    });
}

function loadSelectedPhotos() {
    pause();
    if (selectedDates.size === 0) {
        photos = [];
        updateFrame(0);
        buildTimelineTicks();
        return;
    }
    fetchPhotos({ dates: Array.from(selectedDates) });
}

// Update Active Frame
let loadingTimeout = null;
function showLoadingSpinner(show) {
    const spinner = document.getElementById('loading-overlay');
    if (show) {
        if (!loadingTimeout) {
            loadingTimeout = setTimeout(() => {
                spinner.classList.remove('hidden');
            }, 200); // Only show if takes longer than 200ms
        }
    } else {
        if (loadingTimeout) {
            clearTimeout(loadingTimeout);
            loadingTimeout = null;
        }
        spinner.classList.add('hidden');
    }
}

function updateFrame(index) {
    if (photos.length === 0) return;
    
    // Wrap index range
    if (index < 0) index = 0;
    if (index >= photos.length) index = photos.length - 1;
    
    currentIndex = index;
    const photo = photos[currentIndex];
    
    // Update labels
    document.getElementById('txt-hud-time').textContent = photo.displayTime || (photo.time ? photo.time.split(' ')[1] : '--:--:--');
    document.getElementById('txt-hud-date').textContent = photo.displayDate || (photo.time ? photo.time.split(' ')[0] : photo.date);
    const hudTz = document.getElementById('txt-hud-tz');
    if (hudTz) {
        hudTz.textContent = photo.displayTzAbbr || '';
        hudTz.title = useUtc ? 'Active: UTC. Click to toggle.' : `Active: Browser Timezone (${browserTzInfo?.description || 'Local'}). Click to toggle.`;
    }
    document.getElementById('txt-current-date').textContent = photo.displayDateHeader || formatDateHeader(photo.displayDate || photo.date);
    document.getElementById('txt-current-filename').textContent = photo.filename;
    document.getElementById('txt-frame-index').textContent = `${currentIndex + 1} / ${photos.length}`;
    
    slider.value = currentIndex;
    
    const targetUrl = '/' + photo.path;
    
    // If the active image already shows this, do nothing
    if (activeImgEl.src === window.location.origin + targetUrl || activeImgEl.getAttribute('src') === targetUrl) {
        showLoadingSpinner(false);
        return;
    }
    
    // Synchronous cached fast-path:
    // If the image is already preloaded and complete in the cache,
    // we can set activeImgEl.src directly to bypass double-buffering,
    // which avoids async promise scheduling overhead and guarantees
    // steady 60fps playback.
    const cachedImg = preloadCache.get(targetUrl);
    if (cachedImg && cachedImg.complete) {
        currentLoadId++; // Cancel pending async operations
        activeImgEl.src = targetUrl;
        showLoadingSpinner(false);
        preloadNearbyFrames();
        return;
    }
    
    // Increment request ID to cancel older outstanding requests
    const loadId = ++currentLoadId;
    
    showLoadingSpinner(true);
    
    // Set src on buffer element
    bufferImgEl.src = targetUrl;
    
    // Define the swap function
    const performSwap = () => {
        if (loadId !== currentLoadId) return; // Discard outdated requests
        
        // Swap active classes in DOM
        activeImgEl.classList.remove('active');
        bufferImgEl.classList.add('active');
        
        // Swap JS references
        const temp = activeImgEl;
        activeImgEl = bufferImgEl;
        bufferImgEl = temp;
        
        showLoadingSpinner(false);
        preloadNearbyFrames();
    };

    if (typeof bufferImgEl.decode === 'function') {
        bufferImgEl.decode()
            .then(performSwap)
            .catch(err => {
                // Ignore EncodingError (aborted load due to src change)
                if (loadId === currentLoadId) {
                    if (err.name !== 'EncodingError') {
                        performSwap();
                    }
                }
            });
    } else {
        // Fallback for older browsers
        bufferImgEl.onload = performSwap;
        bufferImgEl.onerror = () => {
            if (loadId === currentLoadId) showLoadingSpinner(false);
        };
    }
}

function formatDateHeader(dateStr) {
    try {
        const parts = dateStr.split('-');
        const date = new Date(parts[0], parts[1] - 1, parts[2]);
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        return date.toLocaleDateString('en-US', options);
    } catch (e) {
        return dateStr;
    }
}

// Preload adjacent frames
function preloadNearbyFrames() {
    if (photos.length === 0) return;
    
    // Dynamic preloading range based on playback speed (minimum 25, up to 150)
    const range = Math.min(photos.length, Math.max(25, Math.round(playbackSpeed * 2.5)));
    const indicesToPreload = [];
    
    for (let i = 1; i <= range; i++) {
        // Prioritize forward direction
        const fwdIdx = currentIndex + i;
        if (fwdIdx < photos.length) indicesToPreload.push(fwdIdx);
        
        // Backward direction
        const bwdIdx = currentIndex - i;
        if (bwdIdx >= 0) indicesToPreload.push(bwdIdx);
    }
    
    indicesToPreload.forEach(idx => {
        const path = photos[idx].path;
        const url = '/' + path;
        
        if (!preloadCache.has(url)) {
            const img = new Image();
            img.src = url;
            preloadCache.set(url, img);
            
            // Keep cache size bounded to the total photo list size (min 300)
            // to prevent the browser from evicting frames during a playback loop.
            const maxCacheSize = Math.max(300, photos.length);
            if (preloadCache.size > maxCacheSize) {
                const firstKey = preloadCache.keys().next().value;
                preloadCache.delete(firstKey);
            }
        }
    });
}

// Sequential background preloading to cache the entire timeline
function startBackgroundPreload() {
    if (photos.length === 0) return;
    
    // Create list of all frame indices
    const indices = [];
    for (let i = 0; i < photos.length; i++) {
        indices.push(i);
    }
    
    // Sort indices to prioritize frames closest to the current frame
    indices.sort((a, b) => {
        const distA = Math.abs(a - currentIndex);
        const distB = Math.abs(b - currentIndex);
        return distA - distB;
    });
    
    // Filter out URLs that are already preloaded
    preloadQueue = indices.map(idx => '/' + photos[idx].path).filter(url => !preloadCache.has(url));
    
    if (!isPreloadingBackground) {
        isPreloadingBackground = true;
        preloadNextInQueue();
    }
}

function preloadNextInQueue() {
    // If playback is playing at high speeds, temporarily pause background preloading
    // to give 100% of browser resources to playback rendering.
    if (isPlaying && playbackSpeed >= 30) {
        isPreloadingBackground = false;
        return;
    }
    
    if (preloadQueue.length === 0) {
        isPreloadingBackground = false;
        return;
    }
    
    const url = preloadQueue.shift();
    
    if (preloadCache.has(url)) {
        // Already loaded, process next immediately
        preloadNextInQueue();
        return;
    }
    
    const img = new Image();
    img.onload = img.onerror = () => {
        // Check after loading if we should continue
        setTimeout(preloadNextInQueue, 25);
    };
    img.src = url;
    preloadCache.set(url, img);
    
    // Keep cache bounded
    const maxCacheSize = Math.max(300, photos.length);
    if (preloadCache.size > maxCacheSize) {
        const firstKey = preloadCache.keys().next().value;
        preloadCache.delete(firstKey);
    }
}

// Draw timeline ticks
function buildTimelineTicks() {
    const ticksContainer = document.getElementById('timeline-ticks');
    ticksContainer.innerHTML = '';
    
    if (photos.length === 0) return;
    
    let lastDate = null;
    const dayBreaks = [];
    
    // Find all day breaks first
    for (let i = 0; i < photos.length; i++) {
        const photo = photos[i];
        const dateKey = photo.displayDate || photo.date;
        if (dateKey !== lastDate) {
            dayBreaks.push({
                index: i,
                date: dateKey,
                month: dateKey.substring(0, 7)
            });
            lastDate = dateKey;
        }
    }
    
    const totalDays = dayBreaks.length;
    
    // Determine label spacing for day breaks
    // We want at most ~8-10 labels on the timeline to prevent overlap
    let labelInterval = 1;
    let showMonthsOnly = false;
    
    if (totalDays > 120) {
        showMonthsOnly = true;
    } else if (totalDays > 40) {
        labelInterval = 7; // weekly labels
    } else if (totalDays > 15) {
        labelInterval = 3; // every 3 days
    }
    
    // Render day breaks
    dayBreaks.forEach((db, dbIdx) => {
        const pct = (db.index / photos.length) * 100;
        
        // Draw tick line
        const marker = document.createElement('div');
        marker.className = 'tick-marker day-break';
        marker.style.left = `${pct}%`;
        ticksContainer.appendChild(marker);
        
        // Draw label based on spacing rules
        let shouldShowLabel = false;
        let labelText = '';
        
        if (showMonthsOnly) {
            // Show label when month changes (or first day)
            if (dbIdx === 0) {
                shouldShowLabel = true;
                labelText = formatMonthLabel(db.date);
            } else {
                const prevDb = dayBreaks[dbIdx - 1];
                if (db.month !== prevDb.month) {
                    shouldShowLabel = true;
                    labelText = formatMonthLabel(db.date);
                }
            }
        } else {
            // Show label based on intervals
            if (dbIdx % labelInterval === 0 || dbIdx === totalDays - 1) {
                shouldShowLabel = true;
                labelText = formatDateLabel(db.date);
            }
        }
        
        if (shouldShowLabel && labelText) {
            const label = document.createElement('div');
            label.className = 'tick-label';
            label.style.left = `${pct}%`;
            label.textContent = labelText;
            ticksContainer.appendChild(label);
        }
    });
    
    // Draw minor time ticks (only if total day breaks is small, otherwise it gets too busy)
    if (totalDays <= 5) {
        const step = Math.max(1, Math.round(photos.length / 8));
        for (let i = step; i < photos.length - step; i += step) {
            // Ensure we aren't drawing right on top of a day break
            const nearDayBreak = dayBreaks.some(db => Math.abs(db.index - i) < (step / 3));
            if (!nearDayBreak) {
                const photo = photos[i];
                const pct = (i / photos.length) * 100;
                
                const marker = document.createElement('div');
                marker.className = 'tick-marker';
                marker.style.left = `${pct}%`;
                ticksContainer.appendChild(marker);
                
                const label = document.createElement('div');
                label.className = 'tick-label';
                label.style.left = `${pct}%`;
                label.textContent = photo.displayTimeShort || (photo.time ? photo.time.split(' ')[1].substring(0, 5) : '');
                ticksContainer.appendChild(label);
            }
        }
    }
}

function formatDateLabel(dateStr) {
    const parts = dateStr.split('-');
    return `${getMonthAbbr(parseInt(parts[1]))} ${parseInt(parts[2])}`;
}

function formatMonthLabel(dateStr) {
    const parts = dateStr.split('-');
    return `${getMonthAbbr(parseInt(parts[1]))} '${parts[0].substring(2)}`;
}

function getMonthAbbr(monthNum) {
    const months = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[monthNum] || '';
}

// Playback Logic
function play() {
    if (isPlaying) return;
    isPlaying = true;
    
    document.querySelector('.icon-play').classList.add('hidden');
    document.querySelector('.icon-pause').classList.remove('hidden');
    
    showHUDIcon('play-icon');
    
    const interval = 1000 / playbackSpeed;
    playbackTimer = setInterval(() => {
        let nextIndex = currentIndex + 1;
        if (nextIndex >= photos.length) {
            if (isLooping) {
                nextIndex = 0;
            } else {
                pause();
                return;
            }
        }
        updateFrame(nextIndex);
    }, interval);
}

function pause() {
    if (!isPlaying) return;
    isPlaying = false;
    
    document.querySelector('.icon-play').classList.remove('hidden');
    document.querySelector('.icon-pause').classList.add('hidden');
    
    showHUDIcon('pause-icon');
    
    if (playbackTimer) {
        clearInterval(playbackTimer);
        playbackTimer = null;
    }
    
    // Restart background preloading for the rest of the frames
    startBackgroundPreload();
}

function togglePlay() {
    if (isPlaying) pause();
    else play();
}

function showHUDIcon(className) {
    const icon = document.querySelector(`.hud-center-icon.${className}`);
    if (!icon) return;
    
    icon.classList.remove('hidden');
    const newIcon = icon.cloneNode(true);
    icon.parentNode.replaceChild(newIcon, icon);
    
    setTimeout(() => {
        newIcon.classList.add('hidden');
    }, 800);
}

function stepForward(amount) {
    if (photos.length === 0) return;
    let nextIndex = currentIndex + amount;
    if (nextIndex >= photos.length) {
        nextIndex = isLooping ? 0 : photos.length - 1;
    }
    updateFrame(nextIndex);
}

function stepBackward(amount) {
    if (photos.length === 0) return;
    let prevIndex = currentIndex - amount;
    if (prevIndex < 0) {
        prevIndex = isLooping ? photos.length - 1 : 0;
    }
    updateFrame(prevIndex);
}

function adjustSpeed(direction) {
    const select = document.getElementById('select-speed');
    const options = Array.from(select.options);
    let newIndex = select.selectedIndex + direction;
    newIndex = Math.max(0, Math.min(newIndex, options.length - 1));
    select.selectedIndex = newIndex;
    select.dispatchEvent(new Event('change'));
}

function toggleLoop() {
    isLooping = !isLooping;
    const btn = document.getElementById('btn-loop');
    if (isLooping) btn.classList.add('active');
    else btn.classList.remove('active');
}

// Zoom & Pan System
function setupZoomPan() {
    viewport.addEventListener('wheel', handleZoom, { passive: false });
    
    viewport.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return; // Only left click
        isDragging = true;
        startX = e.clientX - panX;
        startY = e.clientY - panY;
        viewport.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        panX = e.clientX - startX;
        panY = e.clientY - startY;
        applyTransform();
    });

    window.addEventListener('mouseup', () => {
        if (isDragging) {
            isDragging = false;
            viewport.style.cursor = scale > 1 ? 'grab' : 'default';
        }
    });

    viewport.addEventListener('dblclick', resetZoom);
}

function handleZoom(e) {
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = 1.15;
    const nextScale = e.deltaY < 0 
        ? Math.min(scale * zoomFactor, 10) 
        : Math.max(scale / zoomFactor, 1);

    if (nextScale === 1) {
        resetZoom();
    } else {
        // Zoom relative to mouse cursor position
        const originX = mouseX - rect.width / 2;
        const originY = mouseY - rect.height / 2;
        
        panX = originX - (originX - panX) * (nextScale / scale);
        panY = originY - (originY - panY) * (nextScale / scale);
        scale = nextScale;
        
        applyTransform();
    }
}

function resetZoom() {
    scale = 1;
    panX = 0;
    panY = 0;
    applyTransform();
}

function applyTransform() {
    imageContainer.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
    
    const badgeZoom = document.getElementById('badge-zoom');
    const txtZoomLevel = document.getElementById('txt-zoom-level');
    
    if (scale > 1) {
        badgeZoom.classList.remove('hidden');
        txtZoomLevel.textContent = `${Math.round(scale * 100)}%`;
        viewport.style.cursor = 'grab';
    } else {
        badgeZoom.classList.add('hidden');
        viewport.style.cursor = 'default';
    }
}

// Wire Controls and Events
function setupControls() {
    // Buttons
    document.getElementById('btn-play-pause').addEventListener('click', togglePlay);
    document.getElementById('btn-prev').addEventListener('click', () => { pause(); stepBackward(1); });
    document.getElementById('btn-next').addEventListener('click', () => { pause(); stepForward(1); });
    document.getElementById('btn-jump-back').addEventListener('click', () => { pause(); stepBackward(10); });
    document.getElementById('btn-jump-forward').addEventListener('click', () => { pause(); stepForward(10); });
    document.getElementById('btn-first').addEventListener('click', () => { pause(); updateFrame(0); });
    document.getElementById('btn-last').addEventListener('click', () => { pause(); updateFrame(photos.length - 1); });
    document.getElementById('btn-loop').addEventListener('click', toggleLoop);
    document.getElementById('btn-reset-zoom').addEventListener('click', resetZoom);

    // Timezone Toggle Badges
    const badgeTz = document.getElementById('badge-tz');
    if (badgeTz) {
        badgeTz.addEventListener('click', toggleTimezone);
        badgeTz.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleTimezone();
            }
        });
    }

    const hudTz = document.getElementById('txt-hud-tz');
    if (hudTz) {
        hudTz.addEventListener('click', toggleTimezone);
    }

    // Speed Selector
    document.getElementById('select-speed').addEventListener('change', (e) => {
        playbackSpeed = parseInt(e.target.value);
        if (isPlaying) {
            pause();
            play();
        }
    });

    // Timeline Slider input (active dragging)
    slider.addEventListener('input', (e) => {
        pause();
        updateFrame(parseInt(e.target.value));
    });
    
    // Slider drag completed (mouse release)
    slider.addEventListener('change', (e) => {
        startBackgroundPreload();
    });

    // Timeline Slider hover tooltip
    slider.addEventListener('mousemove', (e) => {
        if (photos.length === 0) return;
        
        const rect = slider.getBoundingClientRect();
        const offsetX = e.clientX - rect.left;
        const pct = Math.max(0, Math.min(offsetX / rect.width, 1));
        const hoverIdx = Math.round(pct * (photos.length - 1));
        
        if (hoverIdx >= 0 && hoverIdx < photos.length) {
            const photo = photos[hoverIdx];
            tooltip.classList.remove('hidden');
            tooltip.style.left = `${offsetX}px`;
            
            const dateStr = photo.displayDate || photo.date;
            const timeStr = photo.displayTimeShort || (photo.time ? photo.time.split(' ')[1].substring(0, 5) : '');
            tooltip.textContent = `${dateStr} ${timeStr}`;
        }
    });

    slider.addEventListener('mouseleave', () => {
        tooltip.classList.add('hidden');
    });

    // Bulk Select Buttons
    document.getElementById('btn-select-all').addEventListener('click', () => {
        dates.forEach(d => selectedDates.add(d.date));
        renderDatesList();
        loadSelectedPhotos();
    });

    document.getElementById('btn-select-none').addEventListener('click', () => {
        selectedDates.clear();
        deactivatePresets();
        renderDatesList();
        loadSelectedPhotos();
    });

    // Presets Click Handles
    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const presetVal = e.target.getAttribute('data-preset');
            applyPreset(presetVal);
        });
    });

    // Help Modal
    const helpModal = document.getElementById('help-modal');
    const toggleHelpModal = () => helpModal.classList.toggle('hidden');
    
    document.getElementById('btn-help-trigger').addEventListener('click', toggleHelpModal);
    document.getElementById('btn-modal-close').addEventListener('click', toggleHelpModal);
    helpModal.addEventListener('click', (e) => {
        if (e.target === helpModal) toggleHelpModal();
    });

    // Keyboard Navigation
    window.addEventListener('keydown', (e) => {
        if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
        
        switch (e.key) {
            case ' ':
                e.preventDefault();
                togglePlay();
                break;
            case 'ArrowRight':
            case 'd':
            case 'D':
                e.preventDefault();
                pause();
                stepForward(1);
                break;
            case 'ArrowLeft':
            case 'a':
            case 'A':
                e.preventDefault();
                pause();
                stepBackward(1);
                break;
            case ']':
            case 'e':
            case 'E':
                e.preventDefault();
                pause();
                stepForward(10);
                break;
            case '[':
            case 'q':
            case 'Q':
                e.preventDefault();
                pause();
                stepBackward(10);
                break;
            case 'ArrowUp':
            case 'w':
            case 'W':
                e.preventDefault();
                adjustSpeed(1);
                break;
            case 'ArrowDown':
            case 's':
            case 'S':
                e.preventDefault();
                adjustSpeed(-1);
                break;
            case 'l':
            case 'L':
                e.preventDefault();
                toggleLoop();
                break;
            case 'z':
            case 'Z':
            case 'r':
            case 'R':
                e.preventDefault();
                resetZoom();
                break;
            case 'Home':
                e.preventDefault();
                pause();
                updateFrame(0);
                break;
            case 'End':
                e.preventDefault();
                pause();
                updateFrame(photos.length - 1);
                break;
            case 'p':
            case 'P':
            case 'u':
            case 'U':
                e.preventDefault();
                triggerGitPull('hotkey');
                break;
            case 't':
            case 'T':
                e.preventDefault();
                toggleTimezone();
                break;
            case '?':
                e.preventDefault();
                toggleHelpModal();
                break;
        }
    });
}

// Git Sync System (.NET BackgroundService + UI Sync)
let lastKnownPullTimestamp = null;

function setupGitSync() {
    const btnSync = document.getElementById('btn-sync-now');
    if (btnSync) {
        btnSync.addEventListener('click', (e) => {
            e.preventDefault();
            triggerGitPull('button');
        });
    }

    // Tab visibility change listener: sync immediately with server background service when returning to tab
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            syncWithServerGitStatus();
        }
    });

    // Initial sync with server's BackgroundService
    syncWithServerGitStatus();

    // Start 1-second countdown timer
    resetCountdown();
    if (countdownTimerId) clearInterval(countdownTimerId);
    countdownTimerId = setInterval(updateCountdownTick, 1000);
}

async function syncWithServerGitStatus() {
    try {
        const response = await fetch('/api/git-status');
        if (!response.ok) return;
        const status = await response.json();

        if (typeof status.nextPullSeconds === 'number') {
            pullCountdownSeconds = status.nextPullSeconds;
            pullTargetTimestamp = Date.now() + status.nextPullSeconds * 1000;
            renderCountdown(pullCountdownSeconds);
        }

        if (status.isPulling) {
            setSyncUIState('pulling');
        }

        // Check if server's BackgroundService pulled new photos while browser was closed or tab was hidden
        if (status.lastPullTime) {
            if (lastKnownPullTimestamp && lastKnownPullTimestamp !== status.lastPullTime) {
                if (status.lastResult && status.lastResult.changed) {
                    const count = status.lastResult.filesChanged || 0;
                    showSyncToast(`Background service pulled ${count > 0 ? count + ' new files' : 'new photos'}`, 'success');
                    setSyncUIState('success', count > 0 ? `+${count}` : 'Updated');
                    await fetchDates();
                    await refreshCurrentPhotos();
                }
            }
            lastKnownPullTimestamp = status.lastPullTime;
        }
    } catch (e) {
        // Fallback silently if offline or server warming up
    }
}

function updateCountdownTick() {
    if (isPullingGit) return;

    const remainingMs = pullTargetTimestamp - Date.now();
    const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
    pullCountdownSeconds = remainingSec;
    renderCountdown(remainingSec);

    if (remainingSec <= 0) {
        triggerGitPull('timer');
    }
}

function renderCountdown(seconds) {
    const el = document.getElementById('txt-sync-countdown');
    if (!el) return;
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    el.textContent = `${m}:${s.toString().padStart(2, '0')}`;
}

function resetCountdown() {
    pullTargetTimestamp = Date.now() + GIT_PULL_INTERVAL_SECONDS * 1000;
    pullCountdownSeconds = GIT_PULL_INTERVAL_SECONDS;
    renderCountdown(pullCountdownSeconds);
}

async function triggerGitPull(source = 'button') {
    if (isPullingGit) return;
    isPullingGit = true;

    setSyncUIState('pulling');

    try {
        const response = await fetch('/api/git-pull', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        const result = await response.json();

        if (result.inProgress) {
            // BackgroundService is currently pulling, wait and poll status
            setTimeout(syncWithServerGitStatus, 2000);
            return;
        }

        if (result.timestamp) {
            lastKnownPullTimestamp = result.timestamp;
        }

        if (result.success) {
            if (result.changed) {
                const count = result.filesChanged || 0;
                const msg = count > 0 
                    ? `Pulled ${count} new file${count === 1 ? '' : 's'}` 
                    : 'Downloaded latest images';
                showSyncToast(msg, 'success');
                setSyncUIState('success', count > 0 ? `+${count}` : 'Updated');

                // Refresh dates list
                await fetchDates();

                // Check active preset and update selectedDates if needed
                const activePreset = document.querySelector('.preset-btn.active');
                if (activePreset) {
                    const presetVal = activePreset.getAttribute('data-preset');
                    if (presetVal === 'all') {
                        selectedDates.clear();
                        dates.forEach(d => selectedDates.add(d.date));
                    } else {
                        const num = parseInt(presetVal);
                        if (!isNaN(num)) {
                            selectedDates.clear();
                            dates.slice(0, num).forEach(d => selectedDates.add(d.date));
                        }
                    }
                    renderDatesList();
                }

                // Refresh photos smoothly without losing user position
                await refreshCurrentPhotos();
            } else {
                setSyncUIState('up-to-date', 'Up to date');
                if (source !== 'timer') {
                    showSyncToast('Already up to date', 'info');
                }
            }
        } else {
            showSyncToast(`Git pull: ${result.output || 'Failed'}`, 'error');
            setSyncUIState('error', 'Failed');
        }
    } catch (err) {
        console.error("Git pull error:", err);
        showSyncToast("Git pull network error", 'error');
        setSyncUIState('error', 'Error');
    } finally {
        isPullingGit = false;
        resetCountdown();
        syncWithServerGitStatus();
    }
}

function setSyncUIState(state, labelText) {
    const badge = document.getElementById('badge-sync');
    const btn = document.getElementById('btn-sync-now');
    const btnLabel = document.getElementById('sync-btn-label');
    const icon = document.getElementById('sync-icon');
    const countdownVal = document.getElementById('txt-sync-countdown');
    const countdownLabel = document.querySelector('.sync-countdown-label');

    if (!badge || !btn || !btnLabel) return;

    if (syncBadgeResetTimeoutId) {
        clearTimeout(syncBadgeResetTimeoutId);
        syncBadgeResetTimeoutId = null;
    }

    if (state === 'pulling') {
        badge.classList.remove('success-flash', 'error-flash');
        badge.classList.add('pulling');
        btn.disabled = true;
        if (icon) icon.classList.add('spinning');
        btnLabel.textContent = 'Pulling...';
        if (countdownVal) {
            countdownVal.textContent = '...';
            countdownVal.classList.add('pulse');
        }
        if (countdownLabel) countdownLabel.textContent = 'Syncing:';
    } else if (state === 'success') {
        badge.classList.remove('pulling', 'error-flash');
        badge.classList.add('success-flash');
        btn.disabled = false;
        if (icon) icon.classList.remove('spinning');
        btnLabel.textContent = labelText || 'Updated!';
        if (countdownVal) countdownVal.classList.remove('pulse');
        if (countdownLabel) countdownLabel.textContent = 'Next pull:';

        syncBadgeResetTimeoutId = setTimeout(() => {
            badge.classList.remove('success-flash');
            btnLabel.textContent = 'Pull Now';
        }, 3500);
    } else if (state === 'up-to-date') {
        badge.classList.remove('pulling', 'error-flash', 'success-flash');
        btn.disabled = false;
        if (icon) icon.classList.remove('spinning');
        btnLabel.textContent = 'Up to date';
        if (countdownVal) countdownVal.classList.remove('pulse');
        if (countdownLabel) countdownLabel.textContent = 'Next pull:';

        syncBadgeResetTimeoutId = setTimeout(() => {
            btnLabel.textContent = 'Pull Now';
        }, 2500);
    } else if (state === 'error') {
        badge.classList.remove('pulling', 'success-flash');
        badge.classList.add('error-flash');
        btn.disabled = false;
        if (icon) icon.classList.remove('spinning');
        btnLabel.textContent = labelText || 'Failed';
        if (countdownVal) countdownVal.classList.remove('pulse');
        if (countdownLabel) countdownLabel.textContent = 'Next pull:';

        syncBadgeResetTimeoutId = setTimeout(() => {
            badge.classList.remove('error-flash');
            btnLabel.textContent = 'Pull Now';
        }, 3500);
    }
}

function showSyncToast(msg, type = 'info') {
    const toast = document.getElementById('sync-toast');
    if (!toast) return;

    if (syncToastTimeoutId) {
        clearTimeout(syncToastTimeoutId);
        syncToastTimeoutId = null;
    }

    toast.className = `sync-toast toast-${type}`;
    toast.textContent = msg;

    syncToastTimeoutId = setTimeout(() => {
        toast.classList.add('hidden');
    }, 3500);
}

async function refreshCurrentPhotos() {
    if (selectedDates.size === 0) return;

    const prevCount = photos.length;
    const wasAtEnd = prevCount > 0 && currentIndex >= prevCount - 1;
    const currentPhotoPath = photos[currentIndex]?.path;

    const queryParts = [];
    queryParts.push(`dates=${encodeURIComponent(Array.from(selectedDates).join(','))}`);
    const url = '/api/photos?' + queryParts.join('&');

    try {
        const response = await fetch(url);
        const newPhotos = await response.json();
        
        photos = newPhotos;
        enrichPhotos(photos);
        slider.min = 0;
        slider.max = Math.max(0, photos.length - 1);

        if (photos.length > 0) {
            if (wasAtEnd) {
                currentIndex = photos.length - 1;
                updateFrame(currentIndex);
            } else if (currentPhotoPath) {
                const newIdx = photos.findIndex(p => p.path === currentPhotoPath);
                if (newIdx !== -1) {
                    currentIndex = newIdx;
                } else if (currentIndex >= photos.length) {
                    currentIndex = photos.length - 1;
                }
                updateFrame(currentIndex);
            }
            buildTimelineTicks();
            startBackgroundPreload();
        }
    } catch (e) {
        console.error("Failed to refresh photos after git pull", e);
    }
}
