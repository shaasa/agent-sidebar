# Info in più sulle card degli agenti

Stato: **implementata e pubblicata** · ramo `main` · versione 0.11.0 · da verificare a schermo: colore del main e advisor

## In breve
- Le card mostrano oggi stato, tempo, token e costo. Il motore espone molto altro.
- Fatte sugli agenti: **cosa sta facendo** (n. 1), **contesto** (n. 2), **tool in corso** (n. 3), **modello ed effort** (n. 4), **scadenza della cache** (n. 8).
- Fatte sul main: contesto, modello, cache, tool, **advisor**, e i **limiti d'uso** 5h/settimanali in un blocco sopra; colore del main a scelta (`main_color`).
- Ogni info si può **spegnere con un'opzione**, come la palette e le notifiche.
- Restano da fare le n. 5, 6, 7, 9, 10 (elenco qui sotto).
- Pubblicate su `main` mentre il ricorso alla directory (che cita `755731a`) è in attesa: scelta di Beatrice.

## Elenco completo delle info possibili

| # | Livello | Info | Come appare | Da dove arriva | Stato |
| --- | --- | --- | --- | --- | --- |
| 1 | ⭐ Principale | **Cosa sta facendo** | "sta leggendo i test di logic.ts" | `label`, il riassunto aggiornato dal motore | ✅ fatta (opzione `activity`) |
| 2 | ⭐ Principale | **Contesto usato** | `▓▓▓░░ 62%` | `tokenCount / contextWindowSize` | ✅ fatta (opzione `context`) |
| 3 | ⭐ Principale | **Tool in corso** | `⚙ Bash` + numero di chiamate | hook `tool.call`, che dice quale agente la fa | ✅ fatta (opzione `tools`) |
| 4 | 👍 Utile | **Modello ed effort** | `sonnet 5.5 · high` | `model`, `effort` | ✅ fatta (opzione `model`) |
| 5 | 👍 Utile | **Sparkline dell'attività** | `▁▃▅▇▆` | `tokenSamples`: ultime 16 letture, circa una ogni 5s | da fare |
| 6 | 👍 Utile | **Fermo da…** | `⏸ fermo da 2m` | `lastRequest.at` | da fare |
| 7 | 👍 Utile | **Worktree** | `📁 worktrees/LUX-42` | `cwd`, solo se diversa da quella della sessione | da fare |
| 8 | 🔧 Avanzata | **Scadenza della cache** | `cache 3m`, poi `cache expired` | `lastRequest.at` + `lastRequest.cacheTtl` | ✅ fatta (opzione `cache`) |
| 9 | 🔧 Avanzata | **Dettaglio dei token** | `in 40k · out 8k · cache 120k` | `usage` | da fare |
| 10 | 🔧 Avanzata | **Avviato da un plugin** | `via <nome plugin>` | `spawnedBy` | da fare |

Da sapere per tutte:
- I **teammate in un pannello tmux a parte** non hanno modello, contesto né costo (n. 2, 4, 9).
- Ogni riga in più su una card vuol dire **meno agenti visibili**: le extra vanno sugli agenti attivi.
- Ogni nuova info ha la **sua opzione** booleana, accesa di default.

## Info possibili per la card del main
Il motore le dà per la sessione principale con `$.session.usage()` e `$.session.model()`.

| # | Info | Come appare | Da dove arriva | Stato |
| --- | --- | --- | --- | --- |
| M1 | **Contesto usato** | barretta come sugli agenti, a sinistra sul bordo in basso | `usage.context.percent` | ✅ fatta |
| M2 | **Modello** | `· opus 5.5` accanto al titolo (l'effort del main il motore non lo dà) | `$.session.model()` | ✅ fatta |
| M3 | **Scadenza della cache** | `cache 4m 12s` | `usage.promptCache.expiresAt` | ✅ fatta |
| M4 | **Limiti d'uso** | blocco **sopra il main**: una riga per finestra con barretta, % e ora del reset (`5h … resets 15:30`, `7d … resets Sat 6 Dec, 09:00`) | `usage.rateLimits` (finestra 5 ore, settimanale), opzione `limits` | ✅ fatta |
| M5 | **Tool in corso** | `⚙ Bash 12s · 23 calls` | hook `tool.call` | ✅ fatta |
| M7 | **Advisor** | `opus 5.5 + fable` accanto al modello, `advisor ×3` sulla riga di stato (anche sugli agenti che l'hanno usato) | impostazione `advisorModel`, chiamate dal hook `turn.step`, opzione `advisor` | ✅ fatta |
| M6 | **Costo totale** | `~$1.84 total` | `usage.cost` | ✅ c'era già |

## Decisioni di questo giro
- **N. 1 — attività**: su una **riga sua**, sotto la riga di stato, in grigio corsivo (`› …`). Non accodata al testo che c'è già.
  - Solo per gli agenti **non finiti**.
  - Solo se dice **qualcosa in più del titolo**: se il motore ripete la descrizione, la riga non c'è.
  - Gli a capo del riassunto diventano spazi; una riga troppo lunga viene tagliata con `…`.
- **N. 4 — modello**: **accanto al titolo**, nell'intestazione, nel **colore della card**.
  - Nome corto: `claude-sonnet-5-5` → `sonnet 5.5`, poi l'effort se c'è.
  - Se lo spazio manca, si accorcia prima il titolo.
  - Anche sulla card del main (M2), senza effort.
- **N. 8 — cache**: sulla riga di stato, dopo il tempo: `cache 4m 12s`, poi `cache expired`.
  - Solo per gli agenti **non finiti**.
  - Durata: 5 minuti o 1 ora, come dice il motore per l'ultima richiesta.
- **N. 2 — contesto**: una **barretta sul bordo in basso, a sinistra**; a destra resta l'etichetta (`general-purpose`, `@nome`). Larga 10 caratteri.
  - Colorata nel colore della card **solo per la parte usata**, il resto grigio scuro; la **% scritta dentro**, al centro.
  - Resta anche sugli agenti finiti (è l'ultima lettura), non occupa righe in più.
  - Sparisce se il pannello è troppo stretto per starci accanto all'etichetta.
  - Anche sulla card del main (M1), dai dati della sessione.
- **N. 3 — tool in corso**: sulla riga di stato, subito dopo lo stato, nel colore della card: `⚙ Bash 12s · 23 calls`.
  - Il tool è l'**ultimo partito** fra quelli in corso; il tempo dice da quanto gira: tanto tempo = agente **bloccato** lì.
  - Finito l'agente, resta solo il **numero di chiamate**.
  - C'è anche sulla card del **main**.
  - Il nome dei tool MCP si accorcia: `mcp__…__slack_send_message` → `slack_send_message`.
  - Il hook legge solo il nome del tool: non cambia né ferma la chiamata.
- **Opzioni** (`/plugin configure agent-sidebar@agent-sidebar` oppure `settings.json` → `pluginConfigs`): `activity`, `model`, `advisor`, `cache`, `context`, `tools`, `limits`, tutte `true` di default; `main_color` vuota (colore della palette).

## Demo finta (`/agent-sidebar demo`)
- Scelta da Beatrice il 2026-12-02 al posto di una demo con subagenti veri: **istantanea, gratis, mostra tutti i casi**.
- `/agent-sidebar demo` aggiunge 7 agenti inventati; `/agent-sidebar demo off` li toglie.
- Casi coperti: ogni stato (in corso, in attesa, inattivo, finito, fallito), un sub-agente annidato, un titolo lunghissimo, tre modelli diversi, una cache che **scade durante la demo** (dopo 45 secondi) e una già scaduta.
- Gli agenti finti **non girano** e non mandano notifiche; quelli veri restano visibili accanto. Cliccandone uno compare "A demo agent has no transcript."
- Non prova i dati veri del motore: per quelli serve ogni tanto una sessione con agenti veri.

## Criteri di accettazione
- **CA-1** Un agente attivo con un riassunto diverso dal titolo mostra la riga `› …` sotto lo stato. Test: `the activity line is…`, `an active card with an activity…`.
- **CA-2** Il modello compare accanto al titolo, nel colore della card, con l'effort se c'è. Test: `the model reads short…`; a schermo: verifica manuale.
- **CA-3** La cache conta alla rovescia e poi dice `cache expired`. Test: `the cache timer counts down…`.
- **CA-4** Ogni opzione a `false` toglie la sua info, e la card torna all'altezza di prima. Test: `heightOf(false)`; a schermo: verifica manuale.
- **CA-5** `/agent-sidebar demo` mostra tutti gli stati e i casi limite; `demo off` li toglie. Test: `the demo shows every status…`, `demo agents sit among the real ones…`.
- **CA-6** La barretta del contesto colora solo la parte usata e scrive la %. Test: `the context share follows the engine…`; a schermo: demo.
- **CA-7** Il tool in corso compare col suo tempo e il conteggio; finito, resta il conteggio. Test: `the tool line shows…`; a schermo: demo.
- **CA-8** La card del main mostra barretta del contesto, modello, cache e limiti d'uso. Test: `the main card reads…`; a schermo: sessione vera (la demo non tocca il main).
- **NR-1** Scroll, gruppi pieghevoli, token, costo e notifiche funzionano come prima. Test esistenti verdi (30/30 alla 0.11.0).

## Verifica manuale (Beatrice)
1. In una sessione col mod aggiornato: `/agent-sidebar demo`.
2. Controllare: riga `›`, modello accanto al titolo, timer della cache.
3. Spegnere una opzione alla volta e controllare che l'info sparisca.
4. Pannello stretto: titolo accorciato, niente righe che vanno a capo.
5. `main_color` (per esempio `blue` o `#4a90d9`): cambia la card del main e le barrette dei limiti.
6. Con un advisor attivo: `modello + advisor` accanto al titolo del main e `advisor ×N` dopo una consultazione.

Già verificati da Beatrice: demo, barretta del contesto, tool, card del main, limiti d'uso.

## Registro
- 2026-12-02 — Scelte con Beatrice le info n. 1, 4, 8 e le opzioni. Implementate sul ramo `main`: validate ok, typecheck ok, 21 test verdi. Manca la verifica a schermo.
- 2026-12-02 — Unita a `main` e pubblicata su GitHub (`285b574`), su richiesta di Beatrice.
- 2026-12-02 — Aggiunta la demo finta (`/agent-sidebar demo`), versione 0.6.0: validate ok, typecheck ok, 23 test verdi.
- 2026-12-02 — Aggiunta la n. 2, barretta del contesto sul bordo (opzione `context`), versione 0.7.0: validate ok, typecheck ok, 24 test verdi.
- 2026-12-02 — Barretta del contesto spostata a sinistra sul bordo in basso, su richiesta di Beatrice.
- 2026-12-02 — Aggiunta la n. 3, tool in corso e numero di chiamate (opzione `tools`), anche sul main: validate ok, typecheck ok, 26 test verdi.
- 2026-12-02 — Fatte M1–M4 sulla card del main (opzione nuova `limits`; a riposo la cache del main si aggiorna ogni 5 secondi), versione 0.8.0: validate ok, typecheck ok, 27 test verdi.
- 2026-12-03 — Limiti d'uso spostati dalla riga del main a un blocco sopra il main: barretta (ambra da 75%, rossa da 90%), % e reset in ora locale (ora per la 5h, giorno e ora per la settimanale); finti durante la demo se il piano non li dà. Versione 0.9.0: validate ok, typecheck ok, 28 test verdi.
- 2026-12-03 — Una riga vuota fra le barrette dei limiti, su richiesta di Beatrice (attaccate non erano belle). Versione 0.9.1.
- 2026-12-03 — Opzione `main_color` (nome o colore hex) per la card del main e le barrette dei limiti: a Beatrice non piace il rosso-arancio. Versione 0.10.0.
- 2026-12-03 — Pannello di tutte le sessioni scartato per ora (Beatrice: «al momento non ci serve»). Aggiunto l'advisor (M7) con opzione `advisor`. Ogni info è un'opzione attivabile dalla configurazione guidata (`/plugin configure`) o da `settings.json` → `pluginConfigs`; README con la tabella completa. Versione 0.11.0.
- 2026-12-03 — 0.11.0 pubblicata su GitHub (`ef34087`, `692ca68`) e aggiornata da Beatrice con `/plugin` update. Da verificare a schermo: colore del main e advisor.
- 2026-12-04 — Ricorso alla directory lasciato perdere (Beatrice: «direi di fregarcene»). Aggiunti i file prodotti: in ogni card (main e agenti) una riga `▸ Files (n)` chiusa di default con i file scritti o modificati da `Write`/`Edit`/`NotebookEdit`; click su un file → anteprima a tutta finestra (markdown formattato, il resto come codice), Esc chiude. 8 file per volta, i più recenti in cima, con una riga per sfogliare gli altri. Opzione `files`: `all` (default), `markdown`, `off` o un elenco di estensioni, scelta di Beatrice. Versione 0.12.0: validate ok, typecheck ok, 38 test verdi. Da verificare a schermo.
- 2026-12-04 — Verifica di Beatrice: l'anteprima si apre a tutta finestra, ma Esc la lasciava come tab accanto agli agenti e un nuovo click non la riapriva intera. Ora un'anteprima lasciata con Esc si chiude, e un click chiude quella aperta prima di riaprire. Versione 0.12.1: validate ok, typecheck ok, 39 test verdi.
- 2026-12-05 — Aggiunti i link, richiesti da Beatrice: sotto Files una riga `▸ Links (n)` con i link web dati nelle risposte dell'agente (o del main), cliccabili, 8 per pagina, i più recenti in cima. Opzione `links` (default attiva). Versione 0.13.0: validate ok, typecheck ok, 42 test verdi. Da verificare a schermo.
- 2026-12-05 — Aggiunto l'indice della chat, richiesto da Beatrice: una regola nel system prompt (`prompt.compose`) chiede a Claude righe `⚓ Titolo` davanti a scelte, elenchi di problemi, decisioni, e `see ⚓ Titolo` invece di ripetere una risposta; il mod le legge dai messaggi disegnati (`ui.render` su `AssistantMessage`) e le elenca sulla card del main in `▸ Index (n)`; un click scorre la chat fino alla risposta (`$.ui.scroll`, solo fullscreen). Le righe `⚓` sono nascoste in chat (restano nel messaggio salvato, che Claude legge); i rimandi sono `⚓ Titolo` dentro una frase, testo semplice. Opzione `index` (default attiva). Opzione nuova `open_at_start` (default attiva): il pannello si apre all'avvio di ogni sessione, una volta sola (chiuso a mano, un aggiornamento del mod non lo riapre). Versione 0.14.0: validate ok, typecheck ok, 49 test verdi. Il salto nella chat non ha un sostituto nei test: da verificare a schermo.
- 2026-12-06 — Aggiunta la stella, richiesta da Beatrice per avere più stelle sul repo (202 cloni unici, 0 stelle): in fondo alla riga dei conteggi `★ star · github`. Un clic su `★ star` mette la stella con il `gh` dell'utente (`gh api -X PUT user/starred/shaasa/agent-sidebar`); senza `gh` apre la pagina del repo (`open`/`xdg-open`); il link `github` apre la pagina ovunque. Messa dal pannello, la stella sparisce anche nelle sessioni dopo (`$.store`). Opzione `star_hint` (default attiva), `network.hosts: api.github.com` in plugin.json, riga ⭐ in cima al README. Versione 0.15.0 (la 1.0.0 si decide a fine settimana): validate ok, typecheck ok, 51 test verdi. Da verificare a schermo, e con un `gh` vero.
- 2026-12-06 — Links accetta anche i file locali, richiesto da Beatrice (i file creati da Bash non comparivano da nessuna parte): link `file:///…` e link markdown a un percorso assoluto, mostrati con il nome del file e la cartella in grigio. Un clic apre il file con l'app di sistema (`open`/`xdg-open`, perché Terminal.app potrebbe non aprire i `file://` da solo). I percorsi nudi nel testo restano fuori: ogni riferimento `file:riga` diventerebbe un link. Versione 0.16.0: validate ok, typecheck ok, 53 test verdi. Da verificare a schermo.
- 2026-12-06 — Versione 1.0.0, decisa da Beatrice senza aspettare la fine settimana, con la prima release su GitHub (tag `v1.0.0`). Nessuna modifica al codice rispetto alla 0.16.0; da qui rinominare o togliere un'opzione vuol dire 2.0.0. Validate ok, 53 test verdi.
- 2026-12-06 — Licenza cambiata da MIT a MIT + Commons Clause, scelta di Beatrice: nessuno deve poter rivendere il mod. Le versioni fino alla 1.0.0 restano MIT. Versione 1.0.1, nessuna modifica al codice: validate ok, 53 test verdi.
- 2026-12-14 — In Files entrano anche i file che le risposte nominano solo con il percorso, richiesto da Beatrice: supera la scelta del 2026-12-06 di lasciare fuori i percorsi nudi. Valgono percorsi assoluti, `~/` e relativi alla cartella di lavoro, solo se il file esiste (`$.fs.stat`); i riferimenti `file:riga` restano fuori, per il motivo di allora. Un file già in elenco tiene il suo posto. Filtro dell'opzione `files`, nessuna opzione nuova. PDF, immagini e file Office si aprono con l'app di sistema invece che nell'anteprima. Versione 1.1.0: validate ok, typecheck ok, 56 test verdi. Da verificare a schermo.
- 2026-12-15 — File, link e indice restavano solo nello stato della sessione e sparivano al riassunto della chat, segnalato da Beatrice: ora si scrivono con `lasts: 'transcript'`, così tornano dopo un riassunto, una ripresa o un ricaricamento della mod (un rewind rimette quelli di quel punto, `/clear` li azzera). Dubbio di Beatrice: dopo un riassunto l'indice può non ritrovare la risposta ancorata. Una voce più vecchia dell'ultimo riassunto (hook `session.compact`, solo main, non `precompute`, ora salvata in `compactedAt`) non prova lo scroll; per le altre, se `$.ui.scroll` rifiuta il salto, la mod cerca nel transcript della sessione (`$.session.info().transcriptPath`, letto a pezzi sotto i 4 MiB) l'ultima risposta del main con quell'ancora e ne mostra la parte nell'anteprima. Resta nella 1.1.0, non ancora rilasciata: validate ok (solo l'avviso già noto su CLAUDE.md), typecheck ok, 59 test verdi; la ricerca provata sul transcript vero di una sessione (10 MB): trovate 4 ancore su 4, anche di prima del riassunto. Da verificare a schermo dopo un riassunto vero.
- 2026-12-15 — Archivio delle domande /btw, richiesto da Beatrice: le risposte spariscono chiusa la finestrella. Verificato prima: nei tipi non c'è evento né componente per la risposta mostrata nella finestrella, ma nel suo transcript del 15/12 una /btw è diventata una fork («⑂ forked …») con la risposta nel report. Quindi: `command.run` su `btw` annota la domanda, `agent.spawn` lega la fork (senza `tool_use_id`, prompt uguale alla domanda), `agent.report` porta la risposta; senza fork vale l'output stampato del comando, se c'è. Riga «Btw (n)» sulla card principale, sempre visibile, con il pulsante «ask aside» (`$.prompt.fill` di `/btw `); un clic su una domanda la mostra con la risposta nell'anteprima. Salvato con `lasts: 'transcript'`, 50 domande, risposte tagliate a 20.000 caratteri. Opzione `btw` (default attiva). Nella 1.1.0: validate ok, typecheck ok, 62 test verdi. Da provare dal vivo: che `/btw` digitato passi da `command.run` e che la fork arrivi con il prompt uguale alla domanda.
- 2026-12-22 — Richiesto da Beatrice: tolta l'opzione `advisor` (l'advisor sparisce il 05/01/2027); la riga di stato, costo e cache va a capo nei pannelli stretti, e il modello che non sta accanto al titolo scende lì. Lo scroll usa le altezze dell'ultimo disegno. Versione 2.0.0, decisa da Beatrice perché si toglie un'opzione: comprende anche il lavoro della 1.1.0, mai rilasciata. Validate ok, typecheck ok, 64 test verdi. Da verificare a schermo.
- 2026-12-22 — Card più ariose, scelta di Beatrice sull'anteprima: riga vuota tra le cifre e gli elenchi (nessuna prima della riga di chiusura), «Btw» diventa «Side questions», ultimo elenco, con il pulsante «+ ask with /btw» su una riga sua. Verificato dal vivo che `/btw` digitato non crea una fork: la risposta resta nella finestrella (`model_call` `side_question`, `isReplyWithheld`) e la mod non la può leggere. Versione 2.1.0: validate ok, typecheck ok, 64 test verdi. Da verificare a schermo.
- 2026-12-22 — Domande a margine in due modi, richiesto da Beatrice: nuova opzione `btw_memory` (default spenta). Spenta, il pulsante «+ side question» mette `/btw ` e non c'è elenco; accesa, mette `/aside `, comando della mod che chiede con `$.model.fork` (contesto della conversazione, senza tool) e tiene le risposte nell'elenco. Tolta la cattura di `/btw` (`command.run`, `agent.spawn`, `agent.report`): non si tiene più nemmeno la `/btw` diventata fork con il suo tasto. Resta nella 2.1.0: validate ok, typecheck ok, test verdi. Da verificare a schermo.
- 2026-12-23 — Scelta di Beatrice: «+ Side question» allineato a sinistra come le altre voci (l'elenco delle domande, con la memoria accesa, sta sopra); l'opzione `btw_memory` avverte nel titolo, nella descrizione e nel README che può consumare più token. Resta nella 2.1.0: validate ok, typecheck ok, test verdi. Da verificare a schermo.
- 2026-12-24 — «Side question», senza il «+», sottolineato nel colore della card, su una riga, scelta di Beatrice dopo aver provato l'idea di un bordo. Resta nella 2.1.0: validate ok, typecheck ok, test verdi. Da verificare a schermo.
- 2026-12-24 — Scelta di Beatrice: «Side question» esce dalla card main e va in alto, sotto le barre dei limiti (c'è anche senza barre), come pulsante a fondo colorato e testo scuro; l'elenco delle domande salvate resta sulla main. Sostituisce la sottolineatura. Resta nella 2.1.0: validate ok, typecheck ok, test verdi. Da verificare a schermo.
