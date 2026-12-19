<div align="center">

# RuStore APK Downloader

**Userscript для прямого скачивания APK и Split APK с веб-версии RuStore без установки клиента**

[![Version](https://img.shields.io/badge/version-1.0.0-0077FF?style=flat-square)](https://raw.githubusercontent.com/VearyTry/RuStore-Downloader/refs/heads/main/userscript.user.js)
[![License: MIT](https://img.shields.io/badge/license-MIT-10b981?style=flat-square)](#лицензия)
[![Userscript](https://img.shields.io/badge/Tampermonkey%20%7C%20Violentmonkey-ready-222222?style=flat-square)](#установка)
[![Telegram](https://img.shields.io/badge/Telegram-@VearyCode-26A5E4?style=flat-square&logo=telegram&logoColor=white)](https://t.me/VearyCode)

<br>

[**Установить скрипт**](https://raw.githubusercontent.com/VearyTry/RuStore-Downloader/refs/heads/main/userscript.user.js)

</div>

---

## Возможности

- **ИИнтерфейс** — на сайте `rustore.ru` кнопка для скачивания автоматически подстраивается под стили сайта.
- **Умный подбор APK** — скрипт сначала пытается получить единый универсальный APK и только при его отсутствии запрашивает Split APK.
- **Поддержка Split APK** — если приложение разделено на части, открывается удобное модальное окно со списком всех файлов, их размерами и кнопкой скачивания всех частей сразу.

---

## Установка

1. Установите менеджер пользовательских скриптов для вашего браузера:
   - [Tampermonkey](https://www.tampermonkey.net/) *(Chrome, Firefox, Edge, Safari)*
   - [Violentmonkey](https://violentmonkey.github.io/) *(Chrome, Firefox, Edge)*
2. Перейдите по прямой ссылке на установку:
   - **[Установить RuStore APK Downloader](https://raw.githubusercontent.com/VearyTry/RuStore-Downloader/refs/heads/main/userscript.user.js)**
3. Подтвердите установку скрипта в открывшемся окне расширения.

---

## Использование

1. Откройте любую страницу приложения в веб-версии RuStore (`https://www.rustore.ru/catalog/app/...` или `https://apps.rustore.ru/app/...`).
2. Нажмите и **удерживайте** кнопку **«Зажмите для APK»**
3. Поведение зависит от типа пакета:
   - **Обычный APK** — скачивание начнётся автоматически в формате `<packageName>_v<version>.apk`.
   - **Split APK** — откроется окно со списком всех частей. Вы можете скачать их по отдельности или все сразу.

> [!TIP]
> Для установки **Split APK** (нескольких `.apk`-файлов одного приложения) используйте **SAI (Split APKs Installer)** на Android или установите их через компьютер командой:
> ```bash
> adb install-multiple *.apk
> ```

---

## Как это работает

Скрипт получает идентификатор пакета из URL страницы и обращается к публичному API RuStore `backapi.rustore.ru` через `GM_xmlhttpRequest`:

1. Загружает метаданные приложения
2. Пробует запросить универсальный APK через `v2/download-link` (`withoutSplits: true`)
3. При неудаче обращается к `v1/download-link`.
4. Если единый пакет недоступен, запрашивает split-части для `arm64-v8a` (`withoutSplits: false`)
5. При необходимости нормализует расширение ссылки (`.zip` → `.apk`) и инициирует загрузку в браузере

### Используемые разрешения (`@grant` / `@connect`)

| Директива | Назначение |
| :--- | :--- |
| `GM_xmlhttpRequest` | Выполнение кросс-доменных запросов к API RuStore |
| `backapi.rustore.ru` | Получение информации о приложении и ссылок на скачивание |
| `static.rustore.ru` | Доступ к CDN-ресурсам RuStore |

---

## Автор

- **VearyTry** — Telegram: [@VearyCode](https://t.me/VearyCode)

---

## Лицензия

Проект распространяется под лицензией **MIT**. Подробнее см. в файле [LICENSE](LICENSE).
