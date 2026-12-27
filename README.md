<div align="center">
  <h1>Gmail Quick Delete for Threads</h1>
  <p>A lightweight userscript that adds a delete button to every message in a Gmail conversation, right next to the star.</p>
  <p>
    <a href="https://raw.githubusercontent.com/NightMean/Gmail-Quick-Delete-for-Threads/main/gmail-quick-delete-for-threads.user.js"><img src="https://img.shields.io/badge/dynamic/regex?url=https%3A%2F%2Fraw.githubusercontent.com%2FNightMean%2FGmail-Quick-Delete-for-Threads%2Fmain%2Fgmail-quick-delete-for-threads.user.js&amp;search=%40version%5Cs%2B%28%5CS%2B%29&amp;replace=%241&amp;label=version&amp;color=blue" alt="Script version"></a>
    <a href="https://www.tampermonkey.net/"><img src="https://img.shields.io/badge/Tampermonkey-supported-00485B?logo=tampermonkey&amp;logoColor=white" alt="Works with Tampermonkey"></a>
    <a href="https://violentmonkey.github.io/"><img src="https://img.shields.io/badge/Violentmonkey-supported-7B4B2A" alt="Works with Violentmonkey"></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/NightMean/Gmail-Quick-Delete-for-Threads" alt="License"></a>
  </p>
  <p>
    <a href="#screenshot">Screenshot</a> ·
    <a href="#features">Features</a> ·
    <a href="#installation">Installation</a> ·
    <a href="#usage">Usage</a>
  </p>
</div>

## Overview

In multi-message Gmail conversation threads, deleting a single email normally requires opening the message kebab menu and scrolling down to find "Delete this message".

Gmail Quick Delete for Threads places a native-styled trash button directly next to the favorite star button in every expanded message header. It deletes the specific message immediately without screen flicker or full thread removal.

## Screenshot

Every open message has its own trash button. Click it, and only that message moves to Trash. The rest of the conversation stays.

<p align="center"><img src="assets/screenshot.png" alt="Gmail conversation with three messages. The trash button next to the star of the second message is circled in red." width="800"></p>

<p align="center"><sub>Gmail with example names and messages. The red circle is added for the screenshot.</sub></p>

## Features

- Zero-flicker instant single-message deletion: Deletes individual emails inside conversation threads with 0ms visual menu flash or popup animation.
- Safe by default: Deletes nothing if it is not certain which message a menu belongs to, and ignores accidental double clicks.
- Trash and Spam protection: The button is not shown in Trash, Spam, or searches that include them, because Gmail deletes messages forever there.
- Native Gmail styling: Matches Gmail's action icons (circular hover container, standard padding, SVG icon) in light and dark themes.
- Keyboard support: Reach the button with Tab and press Enter or Space.
- Clear failure message: Tells you on the page when a message was not deleted.
- Language-independent: Finds the delete action by its menu icon, with text labels for 11 interface languages as a fallback. The tooltip and messages use the same languages, and English for all others.
- TrustedHTML compliant: Constructs SVG element nodes safely using `createElementNS` to satisfy Chrome and Gmail Content Security Policies.
- Efficient MutationObserver: Automatically attaches action buttons when expanding collapsed messages or dynamically loading new emails.

## Requirements

A compatible userscript manager installed in your browser:
- [Tampermonkey](https://www.tampermonkey.net/)
- [Violentmonkey](https://violentmonkey.github.io/)

## Installation

1. Install a userscript manager in your web browser.
2. Open [`gmail-quick-delete-for-threads.user.js`](https://raw.githubusercontent.com/NightMean/Gmail-Quick-Delete-for-Threads/main/gmail-quick-delete-for-threads.user.js) in your browser.
3. Confirm the installation in your userscript manager prompt.

## Usage

1. Open Gmail (`https://mail.google.com/`).
2. Open any conversation thread containing multiple messages.
3. Each expanded message header displays a trash icon beside the star button.
4. Click the trash icon to delete only that specific email.

## Support this project

<p align="center"><sub><sub>
  <a href="https://github.com/sponsors/NightMean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-github.png" width="184" height="37" alt="Sponsor NightMean on GitHub"></a>
  <a href="https://www.buymeacoffee.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-buy-me-a-coffee.png" width="132" height="37" alt="Buy me a coffee"></a>
  <a href="https://ko-fi.com/nightmean"><img src="https://raw.githubusercontent.com/NightMean/NightMean/main/assets/sponsors/sponsor-ko-fi.png" width="184" height="37" alt="Support me on Ko-fi"></a>
</sub></sub></p>

## License

This project is licensed under the [MIT License](LICENSE).
