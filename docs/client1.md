Ich würde den ersten HSC-Client direkt als **nativen Windows Desktop Client mit integriertem Background Service** entwickeln. Nicht einfach als CLI, sondern als richtiges Produkt, das sich einmal einrichten lässt und danach im Hintergrund funktioniert.

Dein Ziel sollte sein, dass ein neuer Entwickler innerhalb von 60 Sekunden mit seiner HSC-Instanz verbunden ist.

## **1. Installation und Onboarding**

Langfristig soll die Installation so aussehen:

```
winget install AGFStudios.HSC
```

Anschließend öffnet sich automatisch der Setup-Assistent.

## **HSC Desktop**

AGF Studios · Windows Client

SETUP ASSISTANT · UI-Konzept

1. **Welcome to HSC**

   Einführung und lokale Systemprüfung.
2. **Connect your instance**

   HSC-Serveradresse eingeben.
3. **Network connection**

   Tailscale-Installation und Tailnet-Verbindung überprüfen.
4. **Authenticate**

   Anmeldung über den Browser per SSO.
5. **Register device**

   Computer bei der HSC-Instanz registrieren.
6. **Configure AI agents**

   Lokale Entwicklungsumgebungen und unterstützte Agenten verbinden.
7. **Ready to work**

   HSC läuft im Hintergrund und synchronisiert den Kontext.

## **2. Welchen Tech-Stack ich verwenden würde**

Da dein HSC-Core bereits in Go geschrieben ist und du eine React-/TypeScript-Console hast, würde ich möglichst viel davon wiederverwenden.

| Komponente           | Technologie                |
| -------------------- | -------------------------- |
| Desktop GUI          | Wails + React + TypeScript |
| Client Core          | Go                         |
| Background Service   | Go                         |
| Lokaler Cache        | SQLite                     |
| Kommunikation        | Bestehende HSC API         |
| Live-Synchronisation | WebSocket                  |
| Authentifizierung    | OIDC / Zitadel             |
| Netzwerk             | Tailscale                  |
| Credential Storage   | Windows DPAPI              |
| Installer            | Inno Setup                 |
| Distribution         | WinGet + GitHub Releases   |
| Agentenanbindung     | MCP                        |

Damit brauchst du keine zusätzliche Electron-Runtime und kannst später auch macOS und Linux unterstützen.

## **3. Client-Architektur**

**HSC Core – Server**

Houses · Stacks · Rooms · Permissions

Tailscale + TLS

**HSC Background Service**

Sync · Auth · Cache · Events · Reconnect

Lokale IPC

**Desktop GUI**

Verwaltung

**HSC CLI**

Terminal

**MCP Bridge**

AI Agents

**Local Cache**

Offline-Zugriff

Besonders wichtig bei deinem Setup: Der Windows-Client sollte sowohl Windows-native Agenten als auch Agenten innerhalb von WSL bedienen können. Du brauchst nicht für jede Entwicklungsumgebung eine unabhängige HSC-Installation.

## **4. So könnte die Desktop-App aussehen**

**HSC Desktop**

&#x20;Overview

&#x20;Houses

&#x20;Agents

&#x20;Network

&#x20;Activity

&#x20;Settings

## **Overview**

Connected

AGF Studios / Developer Workstation

Core connection

### **Online**

Local memory

### **Synced**

**Connected environments**

Windows / Claude Code

WSL / OpenCode

Windows / Antigravity

&#x20;Tailnet connected

v0.1.0

Designkonzept mit beispielhaften Verbindungszuständen.

Die Desktop-App muss dabei nicht dauerhaft geöffnet sein. Im Windows-Systemtray hast du ein kleines HSC-Icon, über das du jederzeit den Synchronisationsstatus überprüfen kannst.

## **5. CLI-Befehle**

Diese Befehle würde ich als öffentliche Client-Schnittstelle vorsehen:

| Befehl               | Funktion                  |
| -------------------- | ------------------------- |
| `hsc setup`          | Setup-GUI öffnen          |
| `hsc login`          | Authentifizieren          |
| `hsc logout`         | Abmelden                  |
| `hsc status`         | Verbindungsstatus         |
| `hsc sync`           | Synchronisation anstoßen  |
| `hsc doctor`         | Systemdiagnose            |
| `hsc agents list`    | Agenten anzeigen          |
| `hsc agents connect` | Agent anbinden            |
| `hsc mcp serve`      | MCP-Schnittstelle starten |
| `hsc logs`           | Client-Logs anzeigen      |
| `hsc version`        | Version anzeigen          |

Updates laufen später einfach über:

```
winget upgrade AGFStudios.HSC
```

WinGet unterstützt Installation, Updates und Deinstallation. Das automatische Öffnen des Setup-Assistenten muss allerdings dein Installer übernehmen. Eine UAC-Abfrage kann bei der Installation eines Windows-Dienstes weiterhin erforderlich sein.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://learn.microsoft.com\&sz=32)

Microsoft Learn+1



Die Paket-ID ist momentan natürlich nur ein Vorschlag und noch nicht veröffentlicht.

## **6. Was ich bei Tailscale beachten würde**

Ich würde Tailscale **optional und nicht fest als Voraussetzung in HSC einbauen**.

- Bestehendes Tailnet erkennen und verwenden.
- Bei fehlender Installation eine geführte Installation anbieten.
- Bei fehlender Anmeldung den Login ermöglichen.
- Bestehende Tailnet-Verbindungen niemals ungefragt überschreiben.
- Alternativ direkte HTTPS-Verbindungen unterstützen.
- HSC-Berechtigungen unabhängig von Tailscale verwalten.

So funktioniert HSC für deine AGF-Infrastruktur, ohne dass zukünftige Open-Source-Nutzer zwingend Tailscale einsetzen müssen.

## **7. Entwicklungsumfang für Client v0.1.0**

### **HSC Windows – v0.1.0**

0/13

Go Client Core implementieren

Wails Desktop-Anwendung erstellen

Setup-Assistent entwickeln

Tailscale-Erkennung integrieren

Authentifizierung und Device Registration

Windows Background Service

Systemtray und Autostart

Lokalen SQLite-Cache implementieren

MCP Bridge für Windows und WSL

Live-Synchronisation zwischen zwei Agenten testen

Inno Setup Installer erstellen

GitHub Actions Release Pipeline

WinGet-Paket veröffentlichen

Dein erster großer Meilenstein sollte sein, dass Claude Code unter Windows eine Information in HSC schreibt und OpenCode unter WSL diese unmittelbar abrufen kann, ohne dass du manuell Kontext übertragen musst.

Damit hättest du erstmals den eigentlichen Mehrwert deiner HSC-Architektur im täglichen Entwicklungsbetrieb demonstriert. Die vorgeschlagene Client-Architektur ist dabei noch ein Entwurf, nicht gegen deinen aktuellen Repository-Stand validiert.