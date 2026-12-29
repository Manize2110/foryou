(function () {
  'use strict';

  const doc = document.documentElement;
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let prefersReduced = motionQuery.matches;
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

  /* =========================================================
     Желание → Роме в Telegram
     Бот @podarokforlove_bot настроен: после «Запустить желание»
     текст автоматически уходит Роме (chat_id 2134026919).
     Если сеть или Telegram недоступны, остаются кнопки
     «Отправить Роме в Telegram» и «Скопировать желание».
     ВАЖНО: токен виден в исходниках страницы — не публикуй ссылку
     широко; при утечке перевыпусти токен у @BotFather.
     ========================================================= */
  const WISH_BOT = {
    token: '9125631938:AAGxvv6fJuFi5ZD6nEK2AeFClAY0TSXQ5zc',
    chatId: '2134026919'
  };

  /* =========================================================
     Появление блоков при прокрутке
     ========================================================= */
  const revealEls = $$('.reveal');
  let revealObserver = null;

  function revealAll() {
    revealEls.forEach((el) => el.classList.add('is-in'));
  }

  function initReveal() {
    if (prefersReduced || !('IntersectionObserver' in window)) {
      revealAll();
      return;
    }
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -5% 0px' }
    );
    revealEls.forEach((el) => revealObserver.observe(el));
  }

  /* =========================================================
     Счётчики дней
     ========================================================= */
  function daysSince(iso) {
    const parts = iso.split('-').map(Number);
    const start = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.max(0, Math.floor((today - start) / 86400000));
  }

  function initCounters() {
    const nodes = $$('[data-days-since]');
    if (!nodes.length) return;

    const targets = new Map();
    nodes.forEach((el) => targets.set(el, daysSince(el.dataset.daysSince)));

    if (prefersReduced || !('IntersectionObserver' in window)) {
      nodes.forEach((el) => (el.textContent = String(targets.get(el))));
      return;
    }

    nodes.forEach((el) => (el.textContent = '0'));

    const animateNumber = (el, target) => {
      const duration = 1100;
      const startTime = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = String(Math.round(target * eased));
        if (p < 1) requestAnimationFrame(step);
        else el.textContent = String(target);
      };
      requestAnimationFrame(step);
    };

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            animateNumber(entry.target, targets.get(entry.target));
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.45 }
    );
    nodes.forEach((el) => io.observe(el));
  }

  /* =========================================================
     Музыка: плейлист из двух песен —
     1) «Валентин Стрыкало — Кладбище самолётов»,
     2) «Твои глаза» (включается сразу после окончания первой),
     затем плейлист повторяется по кругу.
     При входе на сайт пробуем запустить сразу автоматически
     (autoplay + play() на старте и при готовности буфера).
     Если политика браузера блокирует звук без действия пользователя,
     музыка включается с первого касания, клика или клавиши.
     ========================================================= */
  function initMusic() {
    const audio = $('#music');
    const dock = $('#audio-dock');
    const buttons = $$('[data-music-toggle]');
    if (!audio || !dock) return;

    const TARGET_VOLUME = 0.62;
    const PENDING_HINT = 'нажми — включится музыка';
    const GESTURES = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click', 'keydown'];
    const playlist = (audio.dataset.playlist || '')
      .split('|')
      .map((src) => src.trim())
      .filter(Boolean);
    if (!playlist.length) {
      const initial = audio.getAttribute('src');
      if (initial) playlist.push(initial);
    }
    let trackIndex = 0;
    let musicOn = false; // звучит или запускается
    let userPaused = false; // пользователь сам выключил музыку
    let pending = false; // автозапуск заблокирован браузером — ждём первый жест
    let starting = false; // play() ещё не завершился
    let gestureArmed = false;
    let playToken = 0;
    let fadeFrame = 0;
    let fadeToken = 0;
    let hintTimer = 0;

    const tooltipText = () => (musicOn ? 'выключить музыку' : pending ? PENDING_HINT : 'включить музыку');

    const syncUI = () => {
      window.clearTimeout(hintTimer);
      doc.classList.toggle('music-on', musicOn);
      doc.classList.toggle('music-pending', pending);
      const label = musicOn ? 'Выключить музыку' : 'Включить музыку';
      buttons.forEach((btn) => btn.setAttribute('aria-pressed', String(musicOn)));
      $$('[data-music-label]').forEach((el) => (el.textContent = label));
      dock.setAttribute('aria-label', pending ? 'Включить музыку — нажми в любом месте' : label);
      dock.dataset.tooltip = tooltipText();
    };

    const flashTooltip = (text) => {
      window.clearTimeout(hintTimer);
      dock.dataset.tooltip = text;
      hintTimer = window.setTimeout(() => {
        dock.dataset.tooltip = tooltipText();
      }, 2400);
    };

    const fadeTo = (target, duration, done) => {
      cancelAnimationFrame(fadeFrame);
      const token = ++fadeToken;
      const from = audio.volume;
      if (duration <= 0 || prefersReduced) {
        audio.volume = target;
        if (typeof done === 'function') done();
        return;
      }
      const start = performance.now();
      const step = (now) => {
        if (token !== fadeToken) return;
        const p = Math.min(1, (now - start) / duration);
        audio.volume = Math.max(0, Math.min(1, from + (target - from) * p));
        if (p < 1) fadeFrame = requestAnimationFrame(step);
        else if (typeof done === 'function') done();
      };
      fadeFrame = requestAnimationFrame(step);
    };

    const armUnlock = () => {
      if (gestureArmed) return;
      gestureArmed = true;
      GESTURES.forEach((type) => {
        document.addEventListener(type, onFirstGesture, { capture: true, passive: type !== 'keydown' });
      });
    };

    const disarmUnlock = () => {
      if (!gestureArmed) return;
      gestureArmed = false;
      GESTURES.forEach((type) => {
        document.removeEventListener(type, onFirstGesture, true);
      });
    };

    const markTrack = () => {
      audio.dataset.track = String(trackIndex);
    };

    const playSucceeded = (token) => {
      if (token !== playToken) return;
      starting = false;
      pending = false;
      musicOn = true;
      disarmUnlock();
      syncUI();
      fadeTo(TARGET_VOLUME, 700);
    };

    const playFailed = (token, source, error) => {
      if (token !== playToken) return;
      starting = false;
      const blocked = source === 'auto' || (error && error.name === 'NotAllowedError');
      if (blocked) {
        musicOn = false;
        pending = true;
        syncUI();
        armUnlock();
        return;
      }
      musicOn = false;
      pending = false;
      syncUI();
      flashTooltip('музыка не запустилась');
    };

    const beginPlay = (source) => {
      const token = ++playToken;
      starting = true;
      audio.muted = false;
      if (source !== 'next') audio.volume = 0.01;
      let promise;
      try {
        promise = audio.play();
      } catch (err) {
        promise = Promise.reject(err);
      }
      if (promise && typeof promise.then === 'function') {
        promise.then(() => playSucceeded(token), (error) => playFailed(token, source, error));
      } else {
        playSucceeded(token);
      }
    };

    // Когда первый трек заканчивается — сразу запускаем следующий из плейлиста по кругу.
    const playNextTrack = () => {
      if (!playlist.length || userPaused) return;
      if (playlist.length === 1) {
        audio.currentTime = 0;
        if (musicOn) beginPlay('next');
        return;
      }
      trackIndex = (trackIndex + 1) % playlist.length;
      markTrack();
      audio.src = playlist[trackIndex];
      audio.load();
      if (musicOn) {
        audio.volume = TARGET_VOLUME;
        beginPlay('next');
      }
    };

    const requestUserStart = () => {
      disarmUnlock();
      window.clearTimeout(hintTimer);
      userPaused = false;
      pending = false;
      musicOn = true;
      syncUI();
      if (!audio.paused && !audio.ended) {
        fadeTo(TARGET_VOLUME, 480);
        return;
      }
      // Важно: play() вызывается синхронно внутри жеста/клика,
      // иначе мобильные браузеры не засчитывают пользовательскую активацию.
      beginPlay('gesture');
    };

    function onFirstGesture(event) {
      if (!pending || userPaused) {
        disarmUnlock();
        return;
      }
      const target = event.target;
      if (target && typeof target.closest === 'function' && target.closest('[data-music-toggle]')) return;
      if (event.type === 'keydown' && event.repeat) return;
      requestUserStart();
    }

    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (musicOn) {
          userPaused = true;
          musicOn = false;
          pending = false;
          playToken += 1;
          const wasStarting = starting;
          starting = false;
          disarmUnlock();
          syncUI();
          fadeTo(0, wasStarting ? 0 : 260, () => {
            if (!musicOn) audio.pause();
          });
          return;
        }
        requestUserStart();
      });
    });

    audio.loop = false;
    audio.addEventListener('ended', playNextTrack);
    audio.addEventListener('playing', () => {
      if (userPaused) return;
      starting = false;
      pending = false;
      musicOn = true;
      disarmUnlock();
      syncUI();
      if (audio.volume < TARGET_VOLUME) fadeTo(TARGET_VOLUME, 700);
    });

    // Пробуем автозапуск сразу, а также при готовности буфера и возврате на вкладку.
    const tryAutoStart = () => {
      if (userPaused || musicOn || starting) return;
      if (!audio.paused && !audio.ended) {
        musicOn = true;
        pending = false;
        disarmUnlock();
        syncUI();
        fadeTo(TARGET_VOLUME, 700);
        return;
      }
      beginPlay('auto');
    };

    audio.addEventListener('canplay', tryAutoStart, { once: true });
    window.addEventListener('load', tryAutoStart, { once: true });
    window.addEventListener('pageshow', tryAutoStart);

    markTrack();
    syncUI();
    tryAutoStart();
  }

  /* =========================================================
     Видео с объятиями
     ========================================================= */
  function initVideo() {
    const video = $('#hug-video');
    const phone = $('#phone');
    const playBtn = $('#video-play');
    const muteBtn = $('#video-mute');
    const playText = $('#video-play-text');
    const progress = $('#video-progress');
    if (!video || !phone || !playBtn || !muteBtn || !progress) return;

    const setPlayingUI = (playing) => {
      phone.classList.toggle('is-playing', playing);
      muteBtn.hidden = !playing;
    };

    const syncMuteUI = () => {
      const use = muteBtn.querySelector('use');
      muteBtn.setAttribute('aria-label', video.muted ? 'Включить звук' : 'Выключить звук');
      if (use) use.setAttribute('href', video.muted ? '#i-volume-x' : '#i-volume');
    };

    playBtn.addEventListener('click', () => {
      video.muted = false;
      try {
        video.volume = 1;
      } catch (err) {}
      syncMuteUI();
      const promise = video.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          if (playText) playText.textContent = 'Нажми ещё раз, чтобы включить';
        });
      }
    });

    video.addEventListener('click', () => {
      if (video.paused) {
        video.muted = false;
        const promise = video.play();
        if (promise && typeof promise.catch === 'function') promise.catch(() => {});
      } else {
        video.pause();
      }
    });

    muteBtn.addEventListener('click', () => {
      video.muted = !video.muted;
      if (!video.muted && video.volume === 0) video.volume = 1;
      syncMuteUI();
    });

    video.addEventListener('play', () => setPlayingUI(true));
    video.addEventListener('pause', () => setPlayingUI(false));
    video.addEventListener('ended', () => setPlayingUI(false));
    video.addEventListener('timeupdate', () => {
      if (video.duration && isFinite(video.duration)) {
        progress.style.width = Math.min(100, (video.currentTime / video.duration) * 100) + '%';
      }
    });
    video.addEventListener('loadedmetadata', () => {
      progress.style.width = '0%';
    });

    syncMuteUI();
    setPlayingUI(false);

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting && !video.paused) video.pause();
          });
        },
        { threshold: 0.12 }
      );
      io.observe(phone);
    }
  }

  /* =========================================================
     12 причин
     ========================================================= */
  function initReasons() {
    const grid = $('#reasons-grid');
    if (!grid) return;
    const cards = $$('.reason', grid);
    const progressEl = $('#reasons-progress');
    const toggleAllBtn = $('#reasons-toggle-all');

    const getReasonText = (card) => {
      const textEl = card.querySelector('.reason__text');
      return textEl ? textEl.textContent.trim() : '';
    };

    const setCard = (card, open, delay) => {
      const index = cards.indexOf(card) + 1;
      const inner = card.querySelector('.reason__inner');
      const text = getReasonText(card).replace(/[.\s]+$/u, '');
      if (inner) inner.style.transitionDelay = delay ? delay + 'ms' : '0ms';
      card.classList.toggle('is-open', open);
      card.setAttribute('aria-expanded', String(open));
      card.setAttribute(
        'aria-label',
        open
          ? 'Причина ' + index + ': ' + text + '. Нажми, чтобы закрыть.'
          : 'Причина ' + index + '. Нажми, чтобы открыть.'
      );
    };

    const updateProgress = () => {
      const openCount = cards.filter((card) => card.classList.contains('is-open')).length;
      const allOpen = openCount === cards.length;
      if (progressEl) {
        progressEl.innerHTML = allOpen
          ? 'Все 12 причин открыты — хотя на самом деле их больше'
          : 'Открыто <b>' + openCount + '</b> из ' + cards.length;
      }
      if (toggleAllBtn) {
        toggleAllBtn.setAttribute('aria-pressed', String(allOpen));
        toggleAllBtn.setAttribute('aria-label', allOpen ? 'Свернуть все причины' : 'Раскрыть все причины');
        const label = toggleAllBtn.querySelector('span');
        if (label) label.textContent = allOpen ? 'Свернуть все' : 'Раскрыть все';
      }
    };

    cards.forEach((card) => {
      setCard(card, false, 0);
      card.addEventListener('click', () => {
        const open = !card.classList.contains('is-open');
        setCard(card, open, 0);
        updateProgress();
      });
    });

    if (toggleAllBtn) {
      toggleAllBtn.addEventListener('click', () => {
        const allOpen = cards.every((card) => card.classList.contains('is-open'));
        const open = !allOpen;
        cards.forEach((card, i) => {
          const delay = prefersReduced ? 0 : i * 34;
          setCard(card, open, delay);
        });
        updateProgress();
      });
    }

    updateProgress();
  }

  /* =========================================================
     Галерея-полароид и просмотр фото
     ========================================================= */
  function initLightbox() {
    const dialog = $('#lightbox');
    const triggers = $$('.polaroid, .gallery-tile');
    if (!dialog || !triggers.length) return;

    const img = $('#lightbox-img');
    const title = $('#lightbox-title');
    const count = $('#lightbox-count');
    const prevBtn = $('#lightbox-prev');
    const nextBtn = $('#lightbox-next');
    const closeBtn = $('#lightbox-close');
    const stage = $('.lightbox__stage', dialog);

    const items = triggers.map((btn) => {
      const pic = btn.querySelector('img');
      return {
        full: btn.dataset.full,
        caption: btn.dataset.caption || '',
        alt: (pic && pic.alt) || btn.dataset.caption || ''
      };
    });

    let current = 0;
    let lastFocus = null;
    let isOpen = false;

    const preloadNeighbours = () => {
      [-1, 1].forEach((step) => {
        const item = items[(current + step + items.length) % items.length];
        if (item) {
          const pre = new Image();
          pre.src = item.full;
        }
      });
    };

    const render = (index) => {
      current = (index + items.length) % items.length;
      const item = items[current];
      img.src = item.full;
      img.alt = item.alt;
      // Подписи под фото убраны — в просмотрщике остаётся только счётчик.
      if (title) title.textContent = '';
      count.textContent = current + 1 + ' / ' + items.length;
      if (!prefersReduced && typeof img.animate === 'function') {
        img.animate(
          [
            { opacity: 0.25, transform: 'scale(.985)' },
            { opacity: 1, transform: 'scale(1)' }
          ],
          { duration: 280, easing: 'ease-out' }
        );
      }
      preloadNeighbours();
    };

    const lockScroll = () => document.body.classList.add('lightbox-open');
    const unlockScroll = () => document.body.classList.remove('lightbox-open');

    const open = (index, trigger) => {
      lastFocus = trigger || document.activeElement;
      render(index);
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      isOpen = true;
      lockScroll();
    };

    const close = () => {
      if (typeof dialog.close === 'function' && dialog.open) {
        dialog.close();
      } else if (isOpen) {
        dialog.removeAttribute('open');
        handleClosed();
      }
    };

    const handleClosed = () => {
      if (!isOpen && !dialog.open) return;
      isOpen = false;
      unlockScroll();
      img.removeAttribute('src');
      if (lastFocus && typeof lastFocus.focus === 'function') {
        lastFocus.focus({ preventScroll: true });
      }
    };

    dialog.addEventListener('close', () => {
      if (dialog.open) return; // диалог уже открыли заново — не сбрасываем новое фото
      isOpen = false;
      unlockScroll();
      img.removeAttribute('src');
      if (lastFocus && typeof lastFocus.focus === 'function') {
        lastFocus.focus({ preventScroll: true });
      }
    });

    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close();
    });

    closeBtn.addEventListener('click', close);
    prevBtn.addEventListener('click', () => render(current - 1));
    nextBtn.addEventListener('click', () => render(current + 1));

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog || event.target === stage) close();
    });

    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        render(current + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        render(current - 1);
      }
    });

    // Свайпы на телефоне
    let startX = 0;
    let startY = 0;
    let tracking = false;
    stage.addEventListener(
      'touchstart',
      (event) => {
        if (event.touches.length !== 1 || event.target.closest('button')) return;
        tracking = true;
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
      },
      { passive: true }
    );
    stage.addEventListener(
      'touchend',
      (event) => {
        if (!tracking) return;
        tracking = false;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (dx < 0) render(current + 1);
          else render(current - 1);
        }
      },
      { passive: true }
    );

    triggers.forEach((btn, index) => {
      btn.addEventListener('click', () => open(index, btn));
    });

    // Резервный клик по фону, если браузер не поддерживает <dialog>
    if (typeof dialog.showModal !== 'function') {
      dialog.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') close();
      });
    }

    void handleClosed;
  }

  /* =========================================================
     Снег
     ========================================================= */
  function createSnow() {
    const canvas = $('#snow');
    if (!canvas) return { start() {}, stop() {}, resize() {} };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { start() {}, stop() {}, resize() {} };

    let W = 0;
    let H = 0;
    let raf = 0;
    let running = false;
    let lastTime = 0;
    let flakes = [];

    const countFor = (width) => Math.max(26, Math.min(74, Math.round(width / 24)));

    const makeFlakes = () => {
      const count = countFor(W);
      flakes = Array.from({ length: count }, () => {
        const big = Math.random() > 0.82;
        return {
          x: Math.random() * W,
          y: Math.random() * H,
          r: big ? 1.7 + Math.random() * 0.9 : 0.65 + Math.random() * 1.15,
          speed: big ? 0.55 + Math.random() * 0.35 : 0.22 + Math.random() * 0.32,
          drift: (Math.random() - 0.5) * 0.42,
          phase: Math.random() * Math.PI * 2,
          sway: 0.25 + Math.random() * 0.55,
          alpha: big ? 0.34 + Math.random() * 0.24 : 0.24 + Math.random() * 0.3,
          warm: Math.random() > 0.72
        };
      });
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!flakes.length || flakes.length !== countFor(W)) makeFlakes();
      else {
        flakes.forEach((f) => {
          if (f.x > W + 10) f.x = Math.random() * W;
          if (f.y > H + 10) f.y = Math.random() * H;
        });
      }
    };

    const drawFlake = (f) => {
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = f.warm
        ? 'rgba(255, 232, 202, ' + f.alpha + ')'
        : 'rgba(255, 247, 238, ' + f.alpha + ')';
      ctx.fill();
    };

    const loop = (now) => {
      if (!running) return;
      const dt = Math.min(2.4, (now - lastTime) / 16.67 || 1);
      lastTime = now;
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speed * dt;
        f.x += (f.drift + Math.sin(f.phase + now * 0.00055) * f.sway * 0.45) * dt;
        if (f.y > H + 8) {
          f.y = -8;
          f.x = Math.random() * W;
        }
        if (f.x < -10) f.x = W + 8;
        if (f.x > W + 10) f.x = -8;
        drawFlake(f);
      }
      raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (running) return;
      resize();
      running = true;
      lastTime = performance.now();
      raf = requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, W, H);
    };

    return { start, stop, resize };
  }

  /* =========================================================
     Салют и желание
     ========================================================= */
  function initFinale() {
    const finale = $('#wish');
    const canvas = $('#fireworks');
    const form = $('#wish-form');
    const input = $('#wish-input');
    const hint = $('#wish-hint');
    if (!finale || !canvas || !form || !input || !hint) return;

    const ctx = canvas.getContext('2d');
    const reply = $('#wish-reply');
    const star = $('#wish-star');
    const justBtn = $('#fireworks-only');
    const shareBox = $('#wish-share');
    const shareText = $('#wish-share-text');
    const shareTg = $('#wish-send-tg');
    const copyBtn = $('#wish-copy');
    const botToken = typeof WISH_BOT.token === 'string' ? WISH_BOT.token.trim() : '';
    const botChat = typeof WISH_BOT.chatId === 'string' ? WISH_BOT.chatId.trim() : '';
    const botReady = !!(botToken && botChat);
    let defaultHint = hint.textContent;
    let lastWish = '';
    let copyTimer = 0;
    let sendSeq = 0;

    let W = 0;
    let H = 0;
    let particles = [];
    let raf = 0;
    let lastTime = 0;
    let timers = [];

    const colors = {
      gold: ['#f6dba8', '#eec17e', '#fff0d6', '#f3c98e'],
      rose: ['#ffb3c1', '#ff8da5', '#f36b8b', '#ffd6d9'],
      mix: ['#f6dba8', '#ffadbc', '#fff0d6', '#f28ca2', '#e9bd7f']
    };

    const resize = () => {
      const rect = finale.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, Math.round(rect.width));
      H = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const clearCanvas = () => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    };

    const random = (min, max) => min + Math.random() * (max - min);

    const addParticle = (opts) => {
      particles.push(
        Object.assign(
          {
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            gravity: 0.012,
            friction: 0.945,
            life: 80,
            maxLife: 80,
            size: 2,
            color: '#f6dba8',
            shape: 'dot',
            rot: 0,
            vr: 0
          },
          opts
        )
      );
    };

    const heartPoint = (t) => {
      const x = Math.pow(Math.sin(t), 3);
      const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16;
      return { x, y };
    };

    const launchHeart = (cx, cy, scale) => {
      const R = Math.min(W, H) * 0.22 * scale;
      const count = W < 600 ? 58 : 78;
      for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 2;
        const jitter = random(0.9, 1.04);
        const p = heartPoint(t);
        const dx = p.x * R * jitter;
        const dy = p.y * R * jitter - R * 0.08;
        const palette = i % 3 === 0 ? colors.rose : i % 3 === 1 ? colors.gold : colors.mix;
        addParticle({
          x: cx + random(-4, 4),
          y: cy + random(-4, 4),
          vx: dx * 0.064 + random(-0.18, 0.18),
          vy: dy * 0.064 + random(-0.18, 0.18),
          gravity: 0.011,
          friction: 0.941,
          life: random(86, 104),
          maxLife: 104,
          size: random(5.2, 8.6),
          color: palette[Math.floor(Math.random() * palette.length)],
          shape: 'heart',
          rot: random(-0.3, 0.3),
          vr: random(-0.02, 0.02)
        });
      }
      const inner = W < 600 ? 26 : 36;
      for (let i = 0; i < inner; i++) {
        const t = (i / inner) * Math.PI * 2 + 0.1;
        const p = heartPoint(t);
        addParticle({
          x: cx,
          y: cy - R * 0.08,
          vx: p.x * R * 0.56 * 0.068,
          vy: p.y * R * 0.56 * 0.068,
          gravity: 0.01,
          friction: 0.938,
          life: random(72, 90),
          maxLife: 90,
          size: random(2.3, 4),
          color: colors.gold[Math.floor(Math.random() * colors.gold.length)],
          shape: 'spark',
          rot: random(0, Math.PI),
          vr: random(-0.04, 0.04)
        });
      }
    };

    const launchClassic = (cx, cy, palette, scale) => {
      const count = W < 600 ? 54 : 72;
      const maxSpeed = (W < 600 ? 3.9 : 5.1) * scale;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.pow(Math.random(), 0.62) * maxSpeed + 0.45;
        const isSpark = Math.random() > 0.7;
        addParticle({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity: 0.046,
          friction: 0.948,
          life: random(46, 86),
          maxLife: 86,
          size: isSpark ? random(2.5, 4.2) : random(1.2, 2.4),
          color: palette[Math.floor(Math.random() * palette.length)],
          shape: isSpark ? 'spark' : 'dot',
          rot: random(0, Math.PI),
          vr: random(-0.035, 0.035)
        });
      }
    };

    const drawDot = (p, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawSpark = (p, alpha) => {
      const s = p.size * 1.8;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.quadraticCurveTo(0, 0, s, 0);
      ctx.quadraticCurveTo(0, 0, 0, s);
      ctx.quadraticCurveTo(0, 0, -s, 0);
      ctx.quadraticCurveTo(0, 0, 0, -s);
      ctx.fill();
      ctx.restore();
    };

    const drawHeart = (p, alpha) => {
      const s = p.size / 10;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(s, s);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, 4.2);
      ctx.bezierCurveTo(-10.2, -3, -8, -11.2, -3.2, -9.4);
      ctx.bezierCurveTo(-1.2, -8.8, 0, -7.2, 0, -6.2);
      ctx.bezierCurveTo(0, -7.2, 1.2, -8.8, 3.2, -9.4);
      ctx.bezierCurveTo(8, -11.2, 10.2, -3, 0, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const loop = (now) => {
      const dt = Math.min(2, (now - lastTime) / 16.67 || 1);
      lastTime = now;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();

      ctx.save();
      ctx.setTransform(ctx.getTransform());
      ctx.globalCompositeOperation = 'lighter';

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        const damping = Math.pow(p.friction, dt);
        p.vx *= damping;
        p.vy = p.vy * damping + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;

        const remaining = p.life / p.maxLife;
        const alpha = remaining > 0.35 ? 1 : Math.max(0, remaining / 0.35);
        if (p.shape === 'heart') drawHeart(p, alpha);
        else if (p.shape === 'spark') drawSpark(p, alpha);
        else drawDot(p, alpha);
      }
      ctx.restore();

      if (particles.length) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
        clearCanvas();
      }
    };

    const startLoop = () => {
      if (raf) return;
      lastTime = performance.now();
      raf = requestAnimationFrame(loop);
    };

    const celebrate = (withHeart) => {
      if (prefersReduced || !ctx) return;
      resize();
      timers.forEach((id) => window.clearTimeout(id));
      timers = [];
      particles = [];
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      clearCanvas();

      const mobile = W < 620;
      const schedule = (fn, delay) => {
        timers.push(window.setTimeout(fn, delay));
        if (delay === 0) fn();
      };
      // Первый запуск — сразу, остальные с небольшой задержкой
      const launchHeartNow = () => launchHeart(W * 0.5, H * 0.3, mobile ? 0.95 : 1.12);
      if (withHeart) launchHeartNow();
      else launchClassic(W * 0.5, H * 0.29, colors.mix, 1);
      startLoop();

      timers.push(
        window.setTimeout(() => {
          launchClassic(W * 0.24, H * 0.25, colors.gold, mobile ? 0.82 : 1);
          startLoop();
        }, 300)
      );
      timers.push(
        window.setTimeout(() => {
          launchClassic(W * 0.77, H * 0.27, colors.rose, mobile ? 0.8 : 0.96);
          startLoop();
        }, 610)
      );
      timers.push(
        window.setTimeout(() => {
          launchClassic(W * 0.62, H * 0.48, colors.mix, mobile ? 0.68 : 0.82);
          startLoop();
        }, 980)
      );
      void schedule;
    };

    const wishReplies = [
      'Пусть всё загаданное обязательно сбудется. Я в это верю.',
      'Уже летит в небо. Пусть новый год всё исполнит.',
      'Пусть этот год будет добрым к тебе — и пусть мы скорее увидимся.'
    ];
    const burstReplies = [
      'Пусть этот год будет добрым к тебе. И пусть мы увидимся как можно скорее.',
      'Салют в твою честь. Самую красивую, любимую, мою.'
    ];
    let wishStep = 0;
    let burstStep = 0;

    const showReply = (text) => {
      if (!reply) return;
      reply.textContent = text;
      if (!prefersReduced && typeof reply.animate === 'function') {
        reply.animate(
          [
            { opacity: 0, transform: 'translateY(8px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ],
          { duration: 650, easing: 'cubic-bezier(.22,1,.36,1)' }
        );
      }
    };

    const setError = (message) => {
      form.classList.add('is-error');
      hint.textContent = message;
      input.setAttribute('aria-invalid', 'true');
    };

    const clearError = () => {
      form.classList.remove('is-error');
      hint.textContent = defaultHint;
      input.removeAttribute('aria-invalid');
    };

    /* Отправка желания Роме: автоотправка через бота, ссылка в Telegram и копирование */
    const shareMessage = (text) => 'Моё новогоднее желание ✨ «' + text + '»';

    const updateShare = (text) => {
      lastWish = text;
      if (!shareBox) return;
      shareBox.hidden = false;
      shareBox.classList.remove('is-sent');
      if (shareText) {
        shareText.textContent = botReady ? 'Отправляю желание Роме в Telegram…' : 'Хочешь, чтобы Рома тоже увидел твоё желание?';
      }
      if (shareTg) {
        shareTg.hidden = false;
        const url = /^https?:$/i.test(location.protocol) ? location.href.split('#')[0] : 'https://t.me';
        shareTg.href = 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(shareMessage(text));
      }
      if (copyBtn) copyBtn.textContent = 'Скопировать желание';
    };

    const copyWish = async (text) => {
      const value = shareMessage(text);
      let ok = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(value);
          ok = true;
        }
      } catch (e) {
        ok = false;
      }
      if (!ok) {
        const area = document.createElement('textarea');
        area.value = value;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '0';
        area.style.left = '0';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        area.setSelectionRange(0, value.length);
        try {
          ok = document.execCommand('copy');
        } catch (e) {
          ok = false;
        }
        area.remove();
      }
      return ok;
    };

    const sendWishToBot = (text) => {
      const url =
        'https://api.telegram.org/bot' + encodeURIComponent(botToken) + '/sendMessage?chat_id=' + encodeURIComponent(botChat) +
        '&text=' + encodeURIComponent('💌 Желание от Арины:\n\n«' + text + '»');
      return new Promise((resolve, reject) => {
        let done = false;
        const finish = (ok, value) => {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          if (ok) resolve(value);
          else reject(value);
        };
        const timer = window.setTimeout(() => finish(false, new Error('timeout')), 20000);
        fetch(url, { cache: 'no-store' })
          .then((res) => res.json())
          .then((data) => {
            if (!data || !data.ok) throw new Error('telegram error');
            finish(true, data);
          })
          .catch((error) => finish(false, error));
      });
    };

    if (botReady) {
      defaultHint = 'Желание прилетит Роме в Telegram ✨';
      hint.textContent = defaultHint;
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        if (!lastWish) return;
        copyWish(lastWish).then((ok) => {
          copyBtn.textContent = ok ? 'Скопировано ✓' : 'Не вышло — скопируй вручную';
          window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(() => {
            copyBtn.textContent = 'Скопировать желание';
          }, 2400);
        });
      });
    }

    const flyWishStar = (text) => {
      if (!star || prefersReduced) return;
      const short = text.length > 48 ? text.slice(0, 46).trimEnd() + '…' : text;
      star.textContent = short;
      // Ставим звёздочку в свободную полосу неба над заголовком
      const fRect = finale.getBoundingClientRect();
      const content = $('.finale__content', finale) || finale;
      const cTop = content.getBoundingClientRect().top - fRect.top;
      const top = Math.max(64, Math.min(fRect.height * 0.3, cTop - 42));
      star.style.top = Math.round(top) + 'px';
      star.classList.remove('is-flying');
      // перезапуск CSS-анимации
      void star.offsetWidth;
      star.classList.add('is-flying');
    };

    input.addEventListener('input', () => {
      if (form.classList.contains('is-error')) clearError();
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const text = input.value.replace(/\s+/g, ' ').trim();
      if (text.length < 2) {
        setError('Напиши хотя бы одно слово — оно ведь самое важное.');
        input.focus();
        return;
      }
      clearError();
      flyWishStar(text);
      celebrate(true);
      showReply(wishReplies[wishStep % wishReplies.length]);
      wishStep += 1;
      input.value = '';
      input.blur();
      updateShare(text);

      if (botReady && shareBox) {
        const seq = ++sendSeq;
        sendWishToBot(text)
          .then(() => {
            if (seq !== sendSeq) return;
            shareBox.classList.add('is-sent');
            if (shareText) shareText.textContent = 'Желание уже прилетело Роме в Telegram ✨';
            if (shareTg) shareTg.hidden = true;
            hint.textContent = 'Желание уже у Ромы в Telegram ✨';
          })
          .catch(() => {
            if (seq !== sendSeq) return;
            shareBox.classList.remove('is-sent');
            if (shareText) shareText.textContent = 'Само отправить не получилось — отправь в один тап:';
            hint.textContent = 'Автоотправка не сработала — отправь желание кнопкой ниже.';
          });
      }
    });

    if (justBtn) {
      justBtn.addEventListener('click', () => {
        clearError();
        celebrate(false);
        showReply(burstReplies[burstStep % burstReplies.length]);
        burstStep += 1;
      });
    }

    resize();
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => {
        if (!particles.length) resize();
      });
      ro.observe(finale);
    }
    window.addEventListener('resize', () => {
      if (!particles.length) resize();
    });

    void drawSpark;
    void drawDot;
  }

  /* =========================================================
     Интерфейс: прогресс, кнопка «наверх», реакция на смену настроек движения
     ========================================================= */
  function initChrome() {
    const bar = $('#progress-bar');
    const toTop = $('#to-top');
    let ticking = false;

    const update = () => {
      ticking = false;
      const max = doc.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.max(0, Math.min(1, window.scrollY / max)) : 0;
      if (bar) bar.style.transform = 'scaleX(' + progress + ')';
      if (toTop) {
        const visible = window.scrollY > window.innerHeight * 0.8;
        toTop.classList.toggle('is-visible', visible);
        toTop.tabIndex = visible ? 0 : -1;
        if (!visible && document.activeElement === toTop) toTop.blur();
      }
    };

    const requestUpdate = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };

    window.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate, { passive: true });

    if (toTop) {
      toTop.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
      });
    }
    update();
  }

  /* =========================================================
     Запуск
     ========================================================= */
  document.addEventListener('DOMContentLoaded', () => {
    initReveal();
    initCounters();
    initMusic();
    initVideo();
    initReasons();
    initLightbox();
    initFinale();
    initChrome();

    const snow = createSnow();
    if (!prefersReduced) snow.start();
    window.addEventListener('resize', () => {
      if (!prefersReduced) snow.resize();
    }, { passive: true });

    const handleMotionChange = (event) => {
      prefersReduced = event.matches;
      if (prefersReduced) {
        snow.stop();
        revealAll();
      } else {
        snow.start();
      }
    };
    if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', handleMotionChange);
    else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(handleMotionChange);
  });
})();
