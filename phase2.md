Phase 2 sollte das eigentliche Herzstück von HSC werden. Die Webkonsole haben wir als Grundlage, jetzt müssen wir die Technologie entwickeln, wegen der Menschen HSC überhaupt installieren würden.

**Ziel von Phase 2: Ein vollständig funktionsfähiger, selbst gehosteter HSC-Server, auf dem mehrere KI-Agenten gleichzeitig Wissen lesen, schreiben, versionieren und synchronisieren können.**

Ich würde daraus acht Entwicklungspakete machen.

## **HSC – Zielarchitektur Phase 2**

Vorgeschlagene Architektur des HSC-Servers, unabhängig von der Webkonsole.

## **2.1 – Server Foundation**

Priorität: P0 · Fundament

- Go-Modul und Server-Projektstruktur
- Zentraler HSC-Server-Prozess
- HTTP REST API
- Konfigurationssystem über YAML und Umgebungsvariablen
- Strukturierte Logs
- Health- und Readiness-Endpunkte
- Graceful Shutdown
- Datenbankmigrationen
- Dockerfile und Docker Compose
- Persistente Docker-Volumes
- Automatische Ersteinrichtung

Ich würde Go und zunächst SQLite mit WAL-Modus verwenden. Dadurch bleibt HSC leichtgewichtig und benötigt für kleine Installationen keinen zusätzlichen Datenbankserver. Die Eignung für parallele Schreibzugriffe muss allerdings durch Lasttests nachgewiesen werden.

## **2.2 – HSCI Storage Engine**

Priorität: P0 · Kerntechnologie

Hier implementieren wir dein eigenes Adressierungs- und Speichersystem tatsächlich serverseitig.

&#x20;/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I

- HSCI-Parser
- HSCI-Validator
- Kanonische Adressierung
- House CRUD
- Stack CRUD
- Chip CRUD
- Index lesen und schreiben
- Stack-Vererbung gemäß Spezifikation
- Metadatenverwaltung
- Referenzen zwischen Chips
- Volltextsuche
- Atomare Schreiboperationen
- Persistenz nach Server-Neustart

Dieser Teil sollte unabhängig von HTTP und der Webkonsole als internes Go-Package funktionieren.

## **2.3 – Revision Engine**

Priorität: P0 · Versionierung

- Eindeutige Revision IDs
- Parent Revision IDs
- Unveränderliche Revisionshistorie
- Autor und Agent-ID
- Zeitstempel
- Commit Messages
- Content-Hashes
- Diff-Berechnung
- Wiederherstellung alter Revisionen
- Optimistic Concurrency Control
- Prüfung der erwarteten Revision bei Schreibzugriffen

Eine Wiederherstellung sollte eine neue Revision erzeugen, statt die bestehende Historie zu überschreiben.

## **2.4 – Conflict Engine**

Priorität: P0 · Zentrales Alleinstellungsmerkmal

Das ist besonders wichtig, wenn mehrere Agenten parallel arbeiten.

- Gleichzeitige Schreibzugriffe erkennen
- Veraltete Base Revisions erkennen
- Konfliktvarianten mit Client-Hash speichern
- Konfliktstatus pro Chip
- Konflikte über API abrufen
- Manuelle Konfliktauflösung
- Konfliktauflösung durch autorisierte Agenten
- Merge-Revision erzeugen
- Konfliktbenachrichtigungen
- Datenverlust bei konkurrierenden Zugriffen verhindern

**Kein stilles Last-Write-Wins.** Ein Agent darf nicht einfach die Arbeit eines anderen Agenten überschreiben.

## **2.5 – Brain Sync Engine**

Priorität: P0 · Echtzeitsynchronisation

- WebSocket-Server
- Client-Handshake
- Protokollversionierung
- Client-Registrierung
- Eindeutige Client IDs
- Heartbeats
- Online-/Offline-Erkennung
- House- und Stack-Subscriptions
- Event-basierte Synchronisation
- Delta-Synchronisation
- Initiale vollständige Synchronisation
- Reconnect und Session Recovery
- Event-Sequenznummern
- Idempotente Verarbeitung
- Nachholen verpasster Änderungen
- Backpressure für langsame Clients

Ich würde keine vollständigen Datenbestände alle drei Sekunden übertragen. Stattdessen sollte der Server Änderungen direkt publizieren und Heartbeats beziehungsweise regelmäßige Abgleiche zur Absicherung verwenden, sofern das mit deiner Protokollspezifikation vereinbar ist.

## **2.6 – Authentication & Access Control**

Priorität: P0 · Sicherheit

- Initialer Administrator
- Benutzerverwaltung
- Sichere Passwortspeicherung
- Web-Sessions
- Client Registration Keys
- API-Tokens
- Service Accounts
- Agent-Identitäten
- Token-Ablauf und Widerruf
- Rollen und Gruppen
- House-basierte Berechtigungen
- Stack-basierte Berechtigungen
- Read-, Write- und Admin-Scopes
- Serverseitige Berechtigungsprüfung
- Rate Limiting
- Audit Log

OIDC, Zitadel, LDAP und andere Enterprise-Integrationen würde ich zunächst verschieben. Die interne Authentifizierung muss zuerst zuverlässig funktionieren.

## **2.7 – Web Console Integration**

Priorität: P1 · Produktintegration

Jetzt wird aus deinem aktuellen Frontend-Prototyp eine tatsächlich funktionierende Verwaltungsoberfläche.

| Seite              | Backend-Funktion                     |
| ------------------ | ------------------------------------ |
| Houses             | Echte Houses erstellen und verwalten |
| Knowledge Explorer | Stacks, Chips und Index bearbeiten   |
| Revisions          | Historie, Diffs und Restore          |
| Clients            | Registrierte Geräte und Verbindungen |
| Agents             | Echte Agent-Sessions                 |
| Activity           | Live-Events                          |
| Access             | Benutzer, Schlüssel und ACLs         |
| Settings           | Serverkonfiguration und Diagnostik   |
| Onboarding         | Initiale Servereinrichtung           |
| Search             | Echte Wissenssuche                   |

Dafür würde ich den bereits vorhandenen TypeScript-API-Vertrag als Ausgangspunkt verwenden und ihn mit der Go-Implementierung abgleichen.

## **2.8 – Testing & Production Hardening**

Priorität: P0 · Release-Voraussetzung

- Unit Tests für HSCI
- Storage Integration Tests
- Revision Tests
- Conflict Tests
- WebSocket Integration Tests
- Authentication Tests
- Permission Isolation Tests
- Race Condition Tests
- Backup und Restore
- Crash Recovery
- Prometheus-Metriken
- OpenAPI-Dokumentation
- Lasttest mit simulierten Agenten

### **Performance-Ziele**

Das wären meine vorgeschlagenen Zielwerte, keine bereits gemessenen Leistungsdaten.

Gleichzeitige Agenten

# **100+**

Simulierte aktive Sessions

Sync-Latenz im LAN

# **< 100 ms**

p95 unter definierter Last

RAM im Leerlauf

# **< 100 MB**

HSC-Server ohne Webkonsole

Verlorene bestätigte Writes

# **0**

Bei definierten Crash- und Konflikttests

## **Empfohlene Repository-Struktur**

```
hsc/
├── cmd/
│   └── hsc-server/
│       └── main.go
├── internal/
│   ├── config/
│   ├── server/
│   ├── api/
│   ├── hsci/
│   ├── storage/
│   ├── revision/
│   ├── conflict/
│   ├── sync/
│   ├── auth/
│   ├── acl/
│   ├── events/
│   ├── search/
│   └── metrics/
├── pkg/
│   └── protocol/
├── migrations/
├── console/
├── tests/
│   ├── integration/
│   ├── e2e/
│   └── load/
├── docs/
├── go.mod
├── go.sum
├── Dockerfile
└── docker-compose.yml
```

## **Entwicklungsaufwand**

Grobe Aufwandsschätzung mit KI-gestützter Entwicklung inklusive manueller Validierung

2.1 Server Foundation

4 h

2.2 HSCI Engine

8 h

2.3 Revision Engine

6 h

2.4 Conflict Engine

8 h

2.5 Brain Sync

12 h

2.6 Auth & ACL

8 h

2.7 Console Integration

6 h

2.8 Testing & Hardening

12 h

**Geschätzter Gesamtaufwand**

# **64 h**

Planungswert für einen ersten funktionsfähigen Core. Sicherheitsprobleme und komplexe Synchronisationsfehler können den Aufwand erheblich erhöhen.

## **Wann ist Phase 2 abgeschlossen?**

Mein Abnahmeszenario wäre folgendes:

Du startest HSC auf deinem Hetzner-Server mit:

```
docker compose up -d
```

Du öffnest die Webkonsole, erstellst deinen Administrator und legst das House `zeitgeist` an. Anschließend verbindest du 32 simulierte Agenten, die gleichzeitig Wissen lesen und schreiben.

HSC erkennt Konflikte, speichert Revisionen, synchronisiert Änderungen und zeigt sämtliche Aktivitäten live in der Webkonsole an. Danach startest du den Server neu und überprüfst, dass sämtliche bestätigten Änderungen erhalten geblieben sind.

Wenn das zuverlässig funktioniert, ist Phase 2 abgeschlossen.

**Was ich bewusst aus Phase 2 heraushalten würde:** native Desktop-Clients, KI-Inferenz, Embeddings, Vektordatenbanken, automatische KI-Zusammenfassungen, Cloud-Hosting, Billing und weitere Designüberarbeitungen.

HSC soll zuerst eine hervorragende Wissensinfrastruktur werden, kein weiteres All-in-one-KI-Tool.

Go, SQLite, die Performance-Ziele und die Aufwandsschätzung sind meine Architekturvorschläge, noch keine verbindlich festgelegten Anforderungen. Vor der Implementierung sollten wir diese mit deiner bestehenden RFC-0001 abgleichen.