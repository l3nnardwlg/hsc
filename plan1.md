# AGF Brain — RFC-0001

**Titel:** HSCI Storage Architecture & Brain Sync Protocol  
**Autor des Architekturentwurfs:** Lennard / AGF Studios  
**Datum:** 12. Dezember 2026  
**Status:** Draft · Version 0.1  
**Dokumentation:** KI-gestützte Verschriftlichung des eigenständig entwickelten Architekturentwurfs.

## 1. Zielsetzung

AGF Brain ist die zentrale, modellunabhängige Wissensinfrastruktur für AGF Studios. KI-Agenten, Entwickler und Workstations sollen Entscheidungen, technische Informationen und Projektkontext gemeinsam abrufen, bearbeiten und synchronisieren können. Unternehmenswissen bleibt unabhängig vom eingesetzten KI-Anbieter erhalten.

## 2. HSCI Storage Architecture

Das Speichermodell basiert auf hierarchischen Aliasen. Ein House entspricht einem Gebäude, ein Stack einer Etage und ein Chip einem Raum. Der Index enthält das eigentliche Wissen.

| Kürzel | Name | Bedeutung | Namensregeln |
|---|---|---|---|
| H | House | Übergeordnetes Projekt oder Produkt | ASCII-Buchstaben und Zahlen; zwingend lowercase |
| S | Stack | Versionierter Wissensbereich, vergleichbar mit einem Git-Branch | Buchstaben, Zahlen, Punkte, Unterstriche |
| C | Chip | Feature, Subfunktion oder einzelne Wissenseinheit | Buchstaben, Zahlen und Sonderzeichen |
| I | Index | Inhalt einer Wissenseinheit | Text; weitere Formate noch offen |

### 2.1 Adressierung

```text
/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I
```

Beispielinhalt (illustrativ, keine verbindliche Produktentscheidung):

```text
Wir nehmen für Auth Supabase, weil es kostenlos ist.
```

Ein House kann mehrere Stacks enthalten. Ein Stack kann mehrere Chips enthalten. Stacks können unterschiedliche Versionen eines Wissensbereichs darstellen und gemeinsame Informationen nutzen. Die genaue Referenz- und Vererbungssemantik ist noch zu spezifizieren.

House-Aliase werden vor der Verwendung kleingeschrieben. Für Stack und Chip ist keine automatische Kleinschreibung vorgesehen. Die Serialisierung von Sonderzeichen in Chip-Aliasen muss noch eindeutig definiert werden.

## 3. Brain Sync Protocol

Der reguläre Wissensaustausch erfolgt über persistente WebSocket-Verbindungen statt periodischer HTTP-API-Abfragen. Clients wählen ein House und einen Stack als aktiven Arbeitskontext.

```text
Client A ──┐
           ├── AGF Brain ── H: zeitgeist / S: Auth.v1
Client B ──┘

Client C ───── AGF Brain ── H: zeitgeist / S: Database.v1
```

### 3.1 Synchronisationsablauf

1. Client verbindet sich mit AGF Brain.
2. Client wählt House und Stack.
3. Client erhält den Wissensbestand des gewählten Stacks und speichert ihn lokal.
4. Änderungen können lokal vorgenommen werden.
5. Alle drei Sekunden wird ein Brain Sync für die aktiven Clients desselben House-/Stack-Kontexts ausgeführt.
6. Änderungen werden abgeglichen und lokal gespeichert.
7. Bei konkurrierenden Änderungen wird das Konfliktverfahren ausgelöst.

Clients anderer Stacks nehmen nicht an diesem Synchronisationsvorgang teil. Neu hinzukommende Agenten und Entwickler sollen automatisch den aktuellen verfügbaren Wissensstand erhalten.

## 4. Konfliktmanagement

Konkurrierende Änderungen dürfen nicht stillschweigend überschrieben werden. Stattdessen werden beide Varianten separat erhalten.

Ausgangsadresse:

```text
/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}/I
```

Client A und Client B bearbeiten denselben Chip parallel. Beim nächsten Sync wird ein Konflikt festgestellt. Es entstehen zwei Konfliktvarianten:

```text
/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{ClientAHash}/I
/H{zeitgeist}/S{Auth.v1}/C{"Coreauth System"}{ClientBHash}/I
```

Die Client-Hashes dienen der Zuordnung der konkurrierenden Änderungen. Beide Inhalte bleiben erhalten. Die endgültige Auflösung, die Behandlung der ursprünglichen Adresse und die Eindeutigkeit mehrfacher Konflikte desselben Clients sind noch nicht festgelegt.

## 5. Vorgeschlagene technische Ergänzungen (nicht beschlossen)

Die folgenden Punkte ergänzen den ursprünglichen Entwurf und sind vor der Implementierung zu prüfen:

- **Revision IDs:** Jede Änderung referenziert ihre Ausgangsrevision. Der Server erkennt konkurrierende Änderungen anhand dieser Revision statt anhand von Zeitstempeln allein.
- **Konfliktidentität:** Client-Hash plus eindeutige Revision ID, damit wiederholte Konflikte nicht kollidieren.
- **Kanonischer Chip:** Die letzte bestätigte Revision bleibt während eines offenen Konflikts erhalten; Konfliktvarianten werden zusätzlich gespeichert.
- **Initial Sync:** Sofortiger Abgleich beim Verbindungsaufbau; danach regulärer Drei-Sekunden-Takt.
- **Delta Sync:** Nur geänderte Daten übertragen; vollständige Snapshots bei Bedarf.
- **Offline Queue:** Lokale Änderungen bei Verbindungsverlust erhalten und nach Wiederverbindung abgleichen.
- **Audit und Provenienz:** Autor, Zeitpunkt, Ausgangsrevision und Änderungsverlauf speichern.
- **Berechtigungen:** Authentifizierung und serverseitige Lese-/Schreibrechte pro House und Stack.
- **Freigaben:** KI-Vorschläge von verbindlichen menschlich freigegebenen Entscheidungen unterscheiden.
- **Transaktionale Persistenz:** Änderungen und Konflikte dauerhaft und atomar speichern; Wiederholungen idempotent behandeln.

## 6. Vorgeschlagene Komponenten (nicht beschlossen)

| Komponente | Verantwortung |
|---|---|
| Brain Core | Persistenz und zentrale Wissensverwaltung |
| HSCI Engine | Alias-Auflösung und Wissenshierarchie |
| Brain Sync | WebSocket-Synchronisation und Konflikterkennung |
| Brain SDK | Integration von Agenten und Workstations |
| Brain Console | Verwaltung, Audit und Konfliktauflösung |

AGF Portal und AGF AI Orchestrator können als Clients angebunden werden. Die konkrete Deployment-Architektur bleibt offen.

## 7. Offene Architekturentscheidungen

- Wie werden gemeinsame Stack-Inhalte referenziert, vererbt und versioniert?
- Welche Zeichen, Längen und Escaping-Regeln gelten exakt für Aliase?
- Welche Datenformate und Größenlimits unterstützt ein Index?
- Wie werden Konflikte aufgelöst, zusammengeführt oder verworfen?
- Wie werden Löschungen, Umbenennungen und Offline-Konflikte behandelt?
- Welche Konsistenzgarantien bietet Brain Sync bei Netzwerkausfällen?
- Wie werden Clients authentifiziert und ihre Identitäten dauerhaft zugeordnet?
- Welche Daten dürfen Agenten lesen, schreiben oder als verbindlich markieren?
- Welche Datenbank, lokale Persistenz und Backup-Strategie werden verwendet?

## 8. Vorgeschlagene MVP-Abnahmekriterien

- [ ] House-Aliase werden validiert und kleingeschrieben.
- [ ] HSCI-Adressen lassen sich eindeutig auflösen.
- [ ] Clients können einen House-/Stack-Kontext abonnieren.
- [ ] Neue Clients erhalten den aktuellen Wissensbestand.
- [ ] Zwei Clients desselben Stacks synchronisieren Änderungen im Drei-Sekunden-Takt unter normalen Netzwerkbedingungen.
- [ ] Clients anderer Stacks erhalten keine unberechtigten Änderungen.
- [ ] Parallele Änderungen desselben Chips erzeugen nachvollziehbare Konfliktvarianten ohne stillschweigenden Datenverlust.
- [ ] Bestätigte Daten überstehen einen Serverneustart.

---

Dieses RFC dokumentiert einen Architekturentwurf, keine bereits implementierte oder validierte Spezifikation. Abschnitt 1–4 halten die ursprüngliche Idee fest; Abschnitt 5–8 enthalten ergänzende Vorschläge und offene Punkte für die weitere Entwicklung.
