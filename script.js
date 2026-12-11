'use strict';

/* --- Конверт: видео и переход на совпадающей с референсом фазе --- */
(() => {
  const envelope = document.querySelector('[data-envelope]');
  const page = document.querySelector('.page');
  const video = envelope?.querySelector('[data-envelope-video]');
  const openButton = envelope?.querySelector('[data-envelope-open]');
  const skipButton = envelope?.querySelector('[data-envelope-skip]');
  if (!envelope || !page || !video || !openButton || !skipButton) return;
  const root = document.documentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const theme = document.querySelector('meta[name="theme-color"]');
  const scrollY = window.scrollY;
  let opening = false;
  let leaving = false;
  let keyboardOpening = false;
  let watchdog;
  let finishTimer;
  let mp4Fallback = false;
  let playVersion = 0;
  let lastTime = 0;
  let audioSession;
  let previousAudioType;
  // Референс: кадр 144 (6 с); наш обрезанный ролик: кадр 61 (2.542 с).
  const revealAt = 61 / 24;
  let progressFrame;
  const hasVideoFrames = typeof video.requestVideoFrameCallback === 'function';

  function cancelProgress() {
    if (progressFrame === undefined) return;
    if (hasVideoFrames) video.cancelVideoFrameCallback(progressFrame);
    else window.cancelAnimationFrame(progressFrame);
    progressFrame = undefined;
  }

  function watchProgress() {
    if (!opening || leaving) return;
    if (hasVideoFrames) {
      progressFrame = video.requestVideoFrameCallback((now, frame) => {
        progressFrame = undefined;
        if (leaving) return;
        if (frame.mediaTime >= revealAt) reveal();
        else watchProgress();
      });
    } else {
      progressFrame = window.requestAnimationFrame(() => {
        progressFrame = undefined;
        if (leaving) return;
        if (video.currentTime >= revealAt) reveal();
        else watchProgress();
      });
    }
  }


  function muteVideo() {
    video.defaultMuted = true;
    video.muted = true;
    video.setAttribute('muted', '');
    try { video.volume = 0; } catch { /* iOS управляет громкостью системно. */ }
  }

  function mixWithBackgroundAudio() {
    // Best effort: поддержка AudioSession зависит от версии Safari.
    try {
      const session = navigator.audioSession;
      if (!session) return;
      const previous = session.type;
      session.type = 'ambient';
      audioSession = session;
      previousAudioType = previous;
    } catch { /* Видео остаётся muted, даже если API недоступен. */ }
  }

  function finish() {
    if (envelope.hidden) return;
    window.clearTimeout(finishTimer);
    video.pause();
    try {
      if (audioSession?.type === 'ambient') audioSession.type = previousAudioType;
    } catch { /* Не блокируем открытие приглашения из-за AudioSession. */ }
    envelope.hidden = true;
    page.inert = false;
    page.removeAttribute('aria-hidden');
    root.classList.remove('is-envelope-open', 'is-invitation-revealing');
    root.style.removeProperty('--envelope-scrollbar-width');
    root.style.setProperty('scroll-behavior', 'auto');
    window.scrollTo(0, scrollY);
    root.style.removeProperty('scroll-behavior');
    if (theme) theme.setAttribute('content', '#fef6ea');
    if (keyboardOpening) document.getElementById('hero-title')?.focus({ preventScroll: true });
  }

  function reveal() {
    if (leaving) return;
    leaving = true;
    cancelProgress();
    window.clearTimeout(watchdog);
    root.classList.add('is-invitation-revealing');
    envelope.classList.add('is-leaving');
    document.dispatchEvent(new Event('invitation:reveal'));
    if (motion.matches) finish();
    else finishTimer = window.setTimeout(finish, 1300);
  }

  function armWatchdog(delay = 8000) {
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(reveal, delay);
  }

  function fallbackToMp4() {
    if (leaving) return;
    // При ошибке поддерживаемого WebM явно пробуем MP4 один раз.
    if (mp4Fallback || /\.mp4(?:[?#]|$)/i.test(video.currentSrc)) {
      if (opening) reveal();
      return;
    }
    mp4Fallback = true;
    cancelProgress();
    ++playVersion;
    lastTime = 0;
    muteVideo();
    video.src = video.dataset.envelopeMp4;
    video.load();
    if (opening) {
      armWatchdog(12000);
      playVideo();
    }
  }

  function playVideo() {
    cancelProgress();
    watchProgress();
    const version = ++playVersion;
    const failed = error => {
      if (leaving || version !== playVersion) return;
      if (error?.name === 'NotSupportedError') fallbackToMp4();
      else reveal();
    };
    muteVideo();
    try {
      const playback = video.play();
      if (playback) playback.catch(failed);
    } catch (error) { failed(error); }
  }

  openButton.addEventListener('click', event => {
    if (opening || leaving) return;
    opening = true;
    keyboardOpening = event.detail === 0;
    openButton.disabled = true;
    skipButton.hidden = false;
    if (keyboardOpening) skipButton.focus({ preventScroll: true });
    if (motion.matches) return reveal();
    mixWithBackgroundAudio();
    armWatchdog(12000);
    if (video.error) fallbackToMp4();
    else playVideo();
  });
  video.addEventListener('playing', () => { if (opening && !leaving) armWatchdog(); });
  video.addEventListener('timeupdate', () => {
    if (!opening || leaving || video.currentTime <= lastTime) return;
    lastTime = video.currentTime;
    armWatchdog();
  });
  // ended — запасной путь; основной переход привязан к показанному кадру.
  video.addEventListener('ended', () => { if (opening) reveal(); });
  video.addEventListener('error', fallbackToMp4);
  skipButton.addEventListener('click', reveal);
  envelope.addEventListener('transitionend', event => {
    if (leaving && event.target === envelope && event.propertyName === 'opacity') finish();
  });
  envelope.addEventListener('touchmove', event => event.preventDefault(), { passive: false });
  envelope.addEventListener('wheel', event => event.preventDefault(), { passive: false });
  envelope.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); keyboardOpening = true; reveal(); }
    if (event.key === 'Tab') {
      event.preventDefault();
      (opening ? skipButton : openButton).focus({ preventScroll: true });
    }
  });
  motion.addEventListener('change', () => { if (motion.matches && opening) reveal(); });
  muteVideo();
  if (!window.CSS?.supports('scrollbar-gutter: stable')) {
    root.style.setProperty('--envelope-scrollbar-width', `${Math.max(0, window.innerWidth - root.clientWidth)}px`);
  }
  page.inert = true;
  page.setAttribute('aria-hidden', 'true');
  if (theme) theme.setAttribute('content', '#631318');
  root.classList.add('is-envelope-open');
  envelope.hidden = false;
})();


/* ===== Переход замка между первым экраном и приглашением ===== */
(() => {
  const page = document.querySelector('.page');
  const hero = document.querySelector('.hero');
  const invite = document.querySelector('.invite');
  const scene = document.querySelector('[data-castle-scene]');
  const castle = document.querySelector('[data-castle]');
  const archLayer = document.querySelector('.invite__art');
  if (!page || !hero || !invite || !scene || !castle) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let geometry;
  let frame = 0;

  function measure() {
    const pageRect = page.getBoundingClientRect();
    const heroRect = hero.getBoundingClientRect();
    const inviteRect = invite.getBoundingClientRect();
    // Общий слой замка обрезается по нижнему краю invite.
    scene.style.height = String(inviteRect.bottom - pageRect.top) + 'px';
    if (archLayer) {
      archLayer.style.top = `${inviteRect.top - pageRect.top}px`;
      archLayer.style.height = `${inviteRect.height}px`;
    }
    const unit = parseFloat(getComputedStyle(castle).width) / 63;
    const date = hero.querySelector('.hero__date');
    const textUnit = date ? parseFloat(getComputedStyle(date).fontSize) / 2.4 : unit;
    const belowDate = date
      ? date.getBoundingClientRect().bottom - pageRect.top + 6 * textUnit
      : heroRect.top - pageRect.top + 48 * textUnit;
    geometry = {
      startScroll: heroRect.top + window.scrollY,
      endScroll: inviteRect.top + window.scrollY,
      // Крупный замок уходит вправо/вниз; левый срез остаётся за экраном.
      startX: heroRect.left - pageRect.left + heroRect.width - 45 * unit,
      startY: Math.max(heroRect.bottom - pageRect.top - 33 * unit, belowDate),
      startClipBottom: Math.max(0, inviteRect.bottom - heroRect.bottom),
      endX: inviteRect.left - pageRect.left + (inviteRect.width - 114.1 * unit) / 2,
      // Высота замка 760px, нижние 120px выходят за край invite.
      endY: inviteRect.bottom - pageRect.top - (76 - 12) * unit,
    };
    render();
    scene.classList.add('is-ready');
  }

  function render() {
    frame = 0;
    if (!geometry) return;
    const distance = Math.max(1, geometry.endScroll - geometry.startScroll);
    const progress = Math.max(0, Math.min(1, (window.scrollY - geometry.startScroll) / distance));
    // Переход обратим: при прокрутке вверх замок возвращается на первый экран.
    const eased = progress * progress * (3 - 2 * progress);
    const p = reducedMotion.matches ? (progress >= 1 ? 1 : 0) : eased;
    const mix = (start, end) => start + (end - start) * p;
    hero.style.setProperty('--hero-decor-progress', String(p));
    scene.style.setProperty('--castle-bottom-clip', `${mix(geometry.startClipBottom, 0)}px`);
    castle.style.setProperty('--castle-x', `${mix(geometry.startX, geometry.endX)}px`);
    castle.style.setProperty('--castle-y', `${mix(geometry.startY, geometry.endY)}px`);
    castle.style.setProperty('--castle-scale-x', String(mix(1, 1141 / 630)));
    castle.style.setProperty('--castle-scale-y', String(mix(1, 760 / 420)));
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  reducedMotion.addEventListener('change', schedule);
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(page);
  if (document.fonts) document.fonts.ready.then(measure);
  window.addEventListener('load', measure, { once: true });
  measure();
})();

/* ===== Программа дня: активный пункт и точка на SVG-пути ===== */
(() => {
  const section = document.querySelector('[data-timeline]');
  if (!section) return;
  const list = section.querySelector('.timeline__list');
  const items = [...section.querySelectorAll('[data-timeline-item]')];
  const svg = section.querySelector('[data-timeline-svg]');
  const cursor = section.querySelector('[data-timeline-cursor]');
  let path = section.querySelector('[data-timeline-path]');
  if (!list || !items.length || !svg || !cursor || !path) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let centers = [];
  let fractions = items.map((_, i) => i / Math.max(1, items.length - 1));
  let length = 0;
  let markerScaleX = 1;
  let markerScaleY = 1;
  let stops = [];
  let activeIndex = -1;
  let currentFraction = 0;
  let motionFrame = 0;
  let motion = null;
  const moveDuration = 600;

  function measure() {
    centers = items.map(item => {
      const rect = item.getBoundingClientRect();
      return rect.top + window.scrollY + rect.height / 2;
    });
    const bodyRect = list.getBoundingClientRect();
    svg.style.top = `${centers[0] - window.scrollY - bodyRect.top}px`;
    svg.style.height = `${Math.max(1, centers.at(-1) - centers[0])}px`;
    length = path.getTotalLength();
    // Компенсируем растяжение SVG, чтобы круг оставался диаметром 8 CSS px.
    const matrix = svg.getScreenCTM();
    markerScaleX = matrix ? 1 / Math.max(0.001, Math.hypot(matrix.a, matrix.b)) : 1;
    markerScaleY = matrix ? 1 / Math.max(0.001, Math.hypot(matrix.c, matrix.d)) : 1;
    // Координаты остановок кешируем при измерении, без чтения DOM на каждом кадре.
    stops = [...section.querySelectorAll('[data-timeline-stops] circle')].map(element => ({
      element,
      x: Number(element.getAttribute('cx')),
      y: Number(element.getAttribute('cy')),
    }));
    stops.forEach(stop => stop.element.setAttribute('r', '2'));
    render();
  }

  function updateStops(reset = false) {
    stops.forEach(({ element, x, y }, index) => {
      const fraction = fractions[index] ?? index / Math.max(1, stops.length - 1);
      const before = index > 0 ? Math.abs(fraction - fractions[index - 1]) : Infinity;
      const after = index < fractions.length - 1 ? Math.abs(fractions[index + 1] - fraction) : Infinity;
      const interval = Math.max(0.000001, Math.min(before, after));
      const proximity = reset ? 0 : Math.max(0, 1 - Math.abs(currentFraction - fraction) / (interval * 0.35));
      const eased = proximity * proximity * (3 - 2 * proximity);
      // Лёгкое увеличение до 1.4: точка встречает маркер и уменьшается вслед за ним.
      const scale = 1 + 0.4 * eased;
      element.setAttribute('transform', `translate(${x} ${y}) scale(${markerScaleX * scale} ${markerScaleY * scale}) translate(${-x} ${-y})`);
    });
  }

  function placeCursor() {
    const point = path.getPointAtLength(currentFraction * length);
    cursor.setAttribute('transform', `translate(${point.x} ${point.y}) scale(${markerScaleX} ${markerScaleY})`);
    updateStops();
  }

  function animateCursor(now) {
    motionFrame = 0;
    if (!motion) return;
    const progress = Math.max(0, Math.min(1, (now - motion.startedAt) / moveDuration));
    const eased = progress * progress * (3 - 2 * progress);
    currentFraction = motion.from + (motion.to - motion.from) * eased;
    placeCursor();
    if (progress < 1) motionFrame = requestAnimationFrame(animateCursor);
    else motion = null;
  }

  function moveCursorTo(target) {
    // Скролл внутри того же активного пункта не перезапускает движение.
    if (motion && motion.to === target) {
      placeCursor();
      return;
    }
    if (motionFrame) cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    motion = null;
    if (Math.abs(currentFraction - target) < 0.000001) {
      currentFraction = target;
      placeCursor();
      return;
    }
    // Новая цель при быстром скролле берётся из текущей позиции без скачка.
    motion = { from: currentFraction, to: target, startedAt: performance.now() };
    motionFrame = requestAnimationFrame(animateCursor);
  }

  function render() {
    frame = 0;
    if (!centers.length || !length) return;
    if (reducedMotion.matches) {
      if (motionFrame) cancelAnimationFrame(motionFrame);
      motionFrame = 0;
      motion = null;
      section.classList.remove('is-timing-ready');
      items.forEach(item => item.classList.remove('is-active'));
      updateStops(true);
      activeIndex = -1;
      return;
    }
    const center = window.scrollY + window.innerHeight / 2;
    let nearest = 0;
    centers.forEach((value, i) => {
      if (Math.abs(value - center) < Math.abs(centers[nearest] - center)) nearest = i;
    });
    if (nearest !== activeIndex) {
      if (activeIndex >= 0) items[activeIndex].classList.remove('is-active');
      items[nearest].classList.add('is-active');
      activeIndex = nearest;
    }
    moveCursorTo(fractions[nearest]);
    section.classList.add('is-timing-ready');
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }

  /* Внешний файл содержит только геометрию; inline-путь остаётся запасным. */
  async function loadPath() {
    try {
      const response = await fetch(svg.dataset.src);
      if (!response.ok) return;
      const source = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
      const sourcePath = source.querySelector('[data-timeline-path], path');
      const sourceStops = [...source.querySelectorAll('circle:not([data-timeline-cursor])')];
      const viewBox = source.documentElement.getAttribute('viewBox');
      if (!sourcePath || !viewBox) return;
      // Копируем геометрию без переноса скриптов и обработчиков из SVG.
      path.setAttribute('d', sourcePath.getAttribute('d'));
      svg.setAttribute('viewBox', viewBox);
      if (sourceStops.length === items.length) {
        const stops = section.querySelector('[data-timeline-stops]');
        stops.replaceChildren(...sourceStops.map(stop => {
          const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          for (const attr of ['cx', 'cy']) circle.setAttribute(attr, stop.getAttribute(attr) || '0');
          circle.setAttribute('r', '2');
          return circle;
        }));
        // Находим каждую остановку вдоль пути, как в примере с сердечком.
        const total = path.getTotalLength();
        fractions = sourceStops.map(stop => {
          const x = Number(stop.getAttribute('cx'));
          const y = Number(stop.getAttribute('cy'));
          let best = 0;
          let distance = Infinity;
          for (let step = 0; step <= 1200; step++) {
            const p = path.getPointAtLength(total * step / 1200);
            const d = (p.x - x) ** 2 + (p.y - y) ** 2;
            if (d < distance) { distance = d; best = step / 1200; }
          }
          return best;
        });
      }
      measure();
    } catch {
      // При недоступном файле работает встроенная линия с точками.
    }
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  reducedMotion.addEventListener('change', schedule);
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(list);
  if (document.fonts) document.fonts.ready.then(measure);
  window.addEventListener('load', measure, { once: true });
  measure();
  loadPath();
})();

/* ===== Дресс-код: палитра выплывает из-за девушки один раз ===== */
(() => {
  const scene = document.querySelector('[data-dresscode-scene]');
  if (!scene) return;
  const girl = scene.querySelector('.dresscode__girl');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!girl || reducedMotion.matches || !('IntersectionObserver' in window)) return;
  let observer;

  function prepare() {
    if (reducedMotion.matches || !girl.naturalWidth) return;
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      scene.classList.add('is-visible');
      observer.disconnect();
    }, { threshold: 0.25, rootMargin: '0px 0px -10% 0px' });
    scene.classList.add('is-palette-ready');
    observer.observe(scene);
  }

  // Собираем палитру за фигурой только после успешной загрузки девушки.
  if (girl.complete) prepare();
  else girl.addEventListener('load', prepare, { once: true });

  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches) return;
    observer?.disconnect();
    scene.classList.remove('is-palette-ready');
  });
})();

/* ===== Анкета: Nice Select 2 для выбора напитка ===== */
(() => {
  const select = document.querySelector('#rsvp-drink');
  if (!select || !window.NiceSelect) return;
  const instance = window.NiceSelect.bind(select, {
    searchable: false,
    placeholder: 'Выберите напиток',
  });
  select.parentElement.classList.add('is-enhanced');

  function sync() {
    instance.dropdown.classList.toggle('is-placeholder', !select.value);
    instance.dropdown.setAttribute('aria-labelledby', 'rsvp-drink-label');
  }

  select.addEventListener('change', sync);
  select.addEventListener('invalid', event => {
    event.preventDefault();
    instance.dropdown.focus();
    if (!instance.dropdown.classList.contains('open')) instance.dropdown.click();
  });
  document.querySelector('label[for="rsvp-drink"]').addEventListener('click', event => {
    event.preventDefault();
    instance.dropdown.focus();
    if (!instance.dropdown.classList.contains('open')) instance.dropdown.click();
  });
  select.form.addEventListener('reset', () => {
    queueMicrotask(() => { instance.update(); sync(); });
  });
  sync();
})();

/* ===== Отсчёт до сбора гостей: 27 февраля 2027, 11:30 МСК ===== */
(() => {
  const section = document.querySelector('[data-countdown]');
  if (!section) return;
  const target = Date.parse(section.dataset.weddingDatetime);
  if (!Number.isFinite(target)) return;
  const keys = ['days', 'hours', 'minutes', 'seconds'];
  const fields = keys.map(key => ({
    value: section.querySelector(`[data-countdown-value="${key}"]`),
    label: section.querySelector(`[data-countdown-label="${key}"]`),
  }));
  if (fields.some(field => !field.value || !field.label)) return;
  const forms = [
    ['день', 'дня', 'дней'],
    ['час', 'часа', 'часов'],
    ['минута', 'минуты', 'минут'],
    ['секунда', 'секунды', 'секунд'],
  ];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let interval;

  function plural(value, words) {
    const lastTwo = value % 100;
    if (lastTwo >= 11 && lastTwo <= 14) return words[2];
    const last = value % 10;
    return words[last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
  }

  function render(animate = true) {
    // Всегда считаем от реального времени, включая возврат из фоновой вкладки.
    const remaining = Math.max(0, Math.ceil((target - Date.now()) / 1000));
    const values = [
      Math.floor(remaining / 86400),
      Math.floor(remaining / 3600) % 24,
      Math.floor(remaining / 60) % 60,
      remaining % 60,
    ];
    fields.forEach((field, index) => {
      const text = String(values[index]).padStart(2, '0');
      if (!field.digits || field.digits.length !== text.length) {
        field.digits = [...text].map(character => {
          const digit = document.createElement('span');
          digit.className = 'countdown__digit';
          digit.textContent = character;
          return digit;
        });
        field.value.replaceChildren(...field.digits);
      }
      field.digits.forEach((digit, position) => {
        if (digit.textContent === text[position]) return;
        digit.textContent = text[position];
        digit.classList.remove('is-tick');
        if (animate && !reducedMotion.matches) {
          void digit.offsetWidth; // Перезапуск только изменившегося разряда.
          digit.classList.add('is-tick');
        }
      });
      const label = plural(values[index], forms[index]);
      if (field.label.textContent !== label) field.label.textContent = label;
    });
    if (remaining === 0) clearInterval(interval);
  }

  render(false);
  if (target > Date.now()) interval = setInterval(render, 1000);
  window.addEventListener('pageshow', () => render(false));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render(false);
  });
})();
