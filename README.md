# 🎧 Volume Controller Pro

<p align="center">
  <strong>Расширенное управление громкостью и обработкой звука в браузере</strong><br>
  Настрой звук под себя: усиливай сигнал, настраивай звучание и управляй аудиоэффектами.
</p>

<p align="center">
  <img src="icons/icon128.png" alt="Volume Controller Pro" width="112">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-5.2.91-6C5CE7?style=for-the-badge" alt="Version 5.2.91">
  <img src="https://img.shields.io/badge/Browser-Microsoft%20Edge-0A84FF?style=for-the-badge&logo=microsoftedge&logoColor=white" alt="Microsoft Edge">
  <img src="https://img.shields.io/badge/Manifest-V3-2EA44F?style=for-the-badge" alt="Manifest V3">
</p>

---

## ✨ О проекте

**Volume Controller Pro** — браузерное расширение для гибкого управления уровнем и характером звучания. Проект объединяет инструменты усиления, аудиоэффекты, эквализацию и дополнительные средства настройки в одном интерфейсе.

> Версия исходного архива, использованного для этой публикации: **5.2.91**.

## 🔊 Возможности

- **Управление громкостью** — настройка уровня звука для поддерживаемых вкладок и сайтов.
- **Цифровое усиление** — дополнительная регулировка уровня аудиосигнала.
- **Аудиообработка** — набор инструментов для изменения звучания.
- **Эквализация** — настройка частотного баланса и звуковых профилей.
- **Голосовая динамика** — обработка динамики и разборчивости речи.
- **A/B-сравнение** — сравнение обработанного и исходного сигнала, если функция доступна в текущем режиме.
- **Профили и пресеты** — быстрый выбор настроек звучания.
- **Диагностика и тесты** — набор регрессионных тестов для ключевых модулей проекта.
- **Локализация** — английский, русский и украинский языки.

## 🧩 Установка в Microsoft Edge

1. Скачайте архив исходного кода из раздела **Releases** или используйте **Code → Download ZIP**.
2. Распакуйте архив в отдельную папку.
3. Откройте `edge://extensions`.
4. Включите **Режим разработчика**.
5. Нажмите **Загрузить распакованное расширение**.
6. Выберите папку, в которой находится файл `manifest.json`.

## 🖼️ Скриншоты интерфейса

Ниже указаны изображения главной страницы и настроек расширения в тёмной и светлой темах. Файлы размещаются в папке `Screenshot/`.

### Главная страница

| Тёмная тема | Светлая тема |
|---|---|
| ![Extension main page — dark theme](Screenshot/Extension%20home%20page%20-%20dark%20mode.png) | ![Extension main page — light theme](Screenshot/Extension%20home%20page%20-%20light%20mode.png) |
| **Extension main page (dark theme)** | **Extension main page (light theme)** |

### Настройки

| Тёмная тема | Светлая тема |
|---|---|
| ![Extension settings — dark theme](Screenshot/Extension%20settings%20-%20dark%20mode.png) | ![Extension settings — light theme](Screenshot/Extension%20settings%20-%20light%20mode.png) |
| **Extension settings (dark theme)** | **Extension settings (light theme)** |

> Чтобы изображения отображались на GitHub, загрузите четыре PNG-файла с указанными ниже именами в папку `Screenshot/`.

**Ожидаемые имена файлов:**
- `Extension home page - dark mode.png`
- `Extension home page - light mode.png`
- `Extension settings - dark mode.png`
- `Extension settings - light mode.png`

## 🛠️ Разработка и тесты

В проекте используется Manifest V3. Для запуска набора тестов требуется Node.js 20 или новее.

```bash
npm run test:all
```

Отдельные проверки:

```bash
npm run test:sound-presets
npm run test:track-profiles
npm run test:quality-smoke
npm run test:compatibility
npm run test:voice-dynamics-vad
```

## 🌐 Совместимость

- Браузер: Microsoft Edge (Chromium, Manifest V3).
- Минимальная версия Chromium, указанная в манифесте: 116.
- Версия Microsoft Edge, указанная в документации проекта: **158.0.4370.61**.

## 📦 Версии и загрузки

Актуальные опубликованные сборки будут доступны во вкладке [Releases](../../releases).

## ⚠️ Примечание о версии

Этот репозиторий подготавливается из архива **Volume_Controller_Pro_5.2.91.zip**. Номер версии в исходном `manifest.json` и `package.json` — **5.2.91**. Он не переименован в 5.2.96, чтобы не создавать ложное соответствие между названием релиза и содержимым сборки.

---

<p align="center">
  Made with 🎵 for better listening.
</p>
