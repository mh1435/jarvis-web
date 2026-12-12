# Yume Web

Yume offers chat personas and can prepare reminders, small web apps, email drafts, and calendar events. Sign in with Google. Add a Groq or Hugging Face key for chat and a Fish Audio key for persona voice playback.

## Run locally

```sh
npm ci
npm start
```

Open the app and use **Actions** to manage reminders and browser notifications. To prepare an action through chat, try “Gojo, remind me tomorrow at 7 AM and say ‘Training time.’” Review the time and words before saving. For app drafts, use Canvas to inspect and run the generated HTML, or download the file.

## Hosting

- Use `npm ci` as the build command and `npm start` as the start command.
- Set `JARVIS_DATA_DIR` to a private, persistent, writable directory for reminders, browser subscriptions, and Web Push signing keys. The local default is `.jarvis-data`. Run one continuously available server instance for this file-backed scheduler. A sleeping host delays delivery, and replacing its local disk discards that local state.
- Set `JARVIS_PUSH_CONTACT` to your operator's HTTPS URL or `mailto:` contact for Web Push. The default is the repository URL.
- Set `BRAVE_SEARCH_API_KEY` server-side to enable in-app search. The Google search link works independently of this setting.
- Configure the site's authorized JavaScript origin in Google Cloud. Enable the Google Calendar API and configure the OAuth consent screen to allow the calendar events scope if you want to add events directly. Calendar file export works without Calendar permission.
- Serve the site over HTTPS for push notifications. On iPhone and iPad, add Yume to the Home Screen, then enable notifications from the installed web app. The browser and operating system decide when notifications appear. While Yume is open, a due reminder shows an alert and attempts a chime and any saved speech. Tap the page after a reload to allow sound. Recent missed alerts appear for up to ten minutes. Background notifications require permission and cannot guarantee spoken audio on a locked phone.

Drafting mail does not send it. Open the draft in your mail app to choose the recipient and send it.

## Android

Download [Yume 2.2 for Android 8 or later](https://anime-ai-v2.onrender.com/Yume-2.2.apk). The native app stores chats, characters, tasks and a Kairo project on the device. The website has a separate account and data store. Enter a Groq key under Setup for chat and code generation. Your requests go directly to Groq. Simple English commands such as “add task: read”, “start a timer for 10 minutes”, “set an alarm for 7 am” and “remind me in 5 minutes to stretch” work locally.

Microphone permission is requested for dictation. Android 13 and later ask for notification permission for reminders. Local reminders are approximate and cleared on reboot. Use Clock for wake-up alarms. Sharing, calling and calendar actions open system apps for completion.

Kairo imports individual files and ZIPs, including nested project paths. It edits UTF-8 text up to 300 KB per file and can extract plain text from common Office and OpenDocument files. Spreadsheet values may include shared string indices. Binary files are preserved. Build sends the project filenames and up to 48,000 characters of text to Groq. Review incoming changes before applying them. The project limit is 100 files and 8 MiB uncompressed. Export a ZIP before switching projects. HTML previews support local CSS and JS with network access blocked. Other languages can be edited and exported.

To rebuild, set TOOLS to the Android SDK build-tools 35 directory, PLATFORM to the API 35 android.jar file and KEYSTORE to the private signing keystore path outside the repository. Store its password in a private file with the same path plus .pass. Use a JDK with javac or set ECJ to the Eclipse compiler jar. Run `bash android/build.sh`. Keep the signing key for updates and increase versionCode in android/AndroidManifest.xml for each release.

## Kairo and memory

Open [Kairo on the web](https://anime-ai-v2.onrender.com/#kairo) or select Kairo in the sidebar. Build edits the HTML currently in the editor using the selected model. Preview runs the document in a sandbox. Save HTML downloads it before you leave. Android has a multi-file editor and ZIP support under Kairo.

Memory starts enabled. Direct English statements such as “Call me Sam”, “I prefer short answers” and “I code in Python” update preferences across characters. Automatically learned facts are stored separately per browser account or Android installation and included with AI requests. Open Memory from the web sidebar or Android Chat to review, forget or turn off memory. These controls do not erase chat history.
