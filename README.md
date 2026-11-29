# Kidenzz Draw System (KDS)

**A livestream community drawing platform. One community, one canvas, countless possibilities.**

Kidenzz Draw System (KDS) is an interactive drawing platform designed to bring livestream communities closer together through creativity.

Viewers can join a shared waiting queue and get randomly selected to participate in live drawing sessions. Once selected, they gain access to a customizable pixel art canvas, where their creations are synchronized in real time with the host's dashboard.

Whether it's creating funny pixel art, challenging the community, or simply sharing a creative moment, KDS turns livestream viewers into active participants.

## ✨ Features

- **Random Participant Selection** — Fairly selects participants from the waiting queue.
- **Live Drawing Sessions** — Gives each participant a limited amount of time to create their artwork.
- **Real-Time Synchronization** — Streams drawing changes directly to the host dashboard.
- **Customizable Canvas** — Supports independent canvas dimensions from 8×8 to 128×128 pixels.
- **Pixel Art Editor** — Includes drawing tools, eraser, color palette, fill tool, undo, and transparent backgrounds.
- **Host Dashboard** — Allows the host to manage participants, control sessions, and monitor artwork.
- **Community Moderation** — Includes participant removal and temporary or permanent bans.

## 🛠️ Built With

| Technology | Purpose |
|---|---|
| HTML, CSS & JavaScript | Frontend and drawing editor |
| Supabase | Database, authentication, backend functions, and real-time communication |
| Electron | Desktop application for host administration |
| Vite | Development and build tooling |
| Cloudflare Pages | Web hosting |

## 🏗️ Architecture

KDS consists of two main interfaces:

**1. Public Web Interface**

The viewer-facing application, where participants can join the waiting queue and access the drawing editor when selected.

**2. Host Desktop Application**

A dedicated desktop application that allows the host to manage the drawing room, select participants, control sessions, moderate the community, and monitor artwork in real time.

Both interfaces communicate through Supabase.

## 🚀 Project Status

KDS is currently under active development.

Core features such as participant selection, session management, pixel art editing, and real-time drawing synchronization have been implemented.

Future improvements may include additional drawing tools, performance optimizations, and direct integration with game development workflows.

## 🔮 Future Goals

- Export completed drawings as PNG images.
- Integrate community artwork into Unity projects.
- Improve drawing synchronization and recovery.
- Expand customization and moderation options.

## 🔒 Security

KDS uses Supabase authentication and server-side authorization for administrative operations.

Sensitive credentials and privileged API keys must never be exposed in the public frontend or committed to the repository.

## 📜 License

See the [LICENSE](LICENSE) file for licensing information, if one is included.

---

**Created by [Kidenzz](https://github.com/YOUR_USERNAME)**

*Turning livestream communities into creative experiences, one pixel at a time.*
