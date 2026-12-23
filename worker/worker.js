// ArtenQuest-Server f\u00fcr Cloudflare Workers (kostenloser Plan reicht)
//
// Aufgaben:
// 1. Leitet Radar-Abfragen und Bilderkennung an observation.org weiter (Proxy).
// 2. Unterschreibt jede Erkennung von ObsIdentify, damit nur echte Erkennungen geteilt werden k\u00f6nnen.
// 3. Speichert Schulfunde in einer D1-Datenbank: Ort auf ca. 10 m genau, 2 Minuten verz\u00f6gert sichtbar.
//    Fundorte werden nach 14 Tagen gel\u00f6scht; Art, Forschername und Klasse bleiben ein Halbjahr f\u00fcrs Ranking.
// 4. Berechnet das Ranking aus best\u00e4tigten Funden (nur gew\u00fcrfelte Forschernamen, keine echten Namen).
// 6. Ortssuche \u00fcber OpenStreetMap und Artsuche/Fundorte \u00fcber observation.org.
// 5. Sichert den Spielstand jedes Kindes; laden l\u00e4sst er sich nur mit dem Forscher-Code (gespeichert nur als Pr\u00fcfsumme).
//
// Einrichtung: siehe LIESMICH.md. Ben\u00f6tigte Bindungen im Cloudflare-Dashboard:
//   DB      -> D1-Datenbank (Tabelle wird automatisch angelegt)
//   SECRET  -> Secret, beliebiger langer Zufallstext
//   SCHOOLS -> Variable, erlaubte Schul-Kennungen, z. B. "FES-Ratingen"
//   OBS_TOKEN (optional) -> Schul-Zugang von observation.org
//   STATS_KEY (optional) -> Secret, Schluessel fuer die Nutzungsstatistik (?stats in der App)

const ALLOWED_ORIGIN = 'https://mindcraft-fes.github.io';
const DELAY_MS = 2 * 60 * 1000;      // Schulfunde erst nach 2 Minuten zeigen
const GRID = 0.0001;                 // Rundung des Fundorts (ca. 10 m)
const MIN_SHARE_PROB = 0.6;          // nur sichere Erkennungen teilen
const TOKEN_MAX_AGE = 30 * 60 * 1000;// Erkennung muss in den letzten 30 Minuten passiert sein
const KEEP_DAYS = 14;                // Fundorte nach 14 Tagen l\u00f6schen
const RANK_DAYS = 180;               // Funde ohne Ort f\u00fcr das Ranking ein Halbjahr behalten
const ADJ = ['Flinker','Stiller','Wacher','Mutiger','Schlauer','Leiser','Schneller','Kluger','Wilder','Tapferer','Neugieriger','Listiger','Geduldiger','Munterer','Scharfer','Heller'];
const TIER = ['Dachs','Falke','Igel','Luchs','Specht','Fuchs','Molch','Kauz','Biber','Otter','Hirsch','Reiher','Uhu','Wiesel','K\u00e4fer','Frosch'];
const NAME_RE = new RegExp('^(' + ADJ.join('|') + ') (' + TIER.join('|') + ') [1-9][0-9]$');
// Seit 6.34: eigener Forschername (3-16 Zeichen) mit Wortfilter (gleiche Liste wie in der App)
const BADW = ['arsch','fick','fuck','fuk','scheis','shit','hure','nutte','wichs','wix','fotze','schlampe','penis','vagina','sex','porn','nazi','hitler','hitla','heil ','nigg','neger','schwuchtel','spast','mongo','behindert','missgeb','idiot','kack','pimmel','titte','bitch','slut','cock','cunt','hurens','kanake','isis','terror','koks','kiffe','bastard','vergewalt','toete','kill','mord','loser','lappen','dumm','doof','bloed','pisse','kotz','furz','sau ','schwein','ss ','kz '];
const normName = n => String(n || '').toLowerCase().replace(/\u00e4/g, 'ae').replace(/\u00f6/g, 'oe').replace(/\u00fc/g, 'ue').replace(/\u00df/g, 'ss').replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/[^a-z ]/g, '');
const FREE_RE = /^[A-Za-z\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\u00df0-9][A-Za-z\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\u00df0-9 \-]{1,14}[A-Za-z\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\u00df0-9]$/;
function nameOK(n) {
  n = String(n || '');
  if (NAME_RE.test(n)) return true;
  if (!FREE_RE.test(n) || /\s\s/.test(n)) return false;
  const z = ' ' + normName(n) + ' ', zz = z.replace(/ /g, '');
  return !BADW.some(w => w.endsWith(' ') ? z.includes(' ' + w) : zz.includes(w));
}
// Seltenheit legt der Server fest (nicht das Handy): Arten aus dem ArtenDex mit Stufe 2\u20134, alle anderen Stufe 1
const RARITY = {"Vespa crabro":2,"Fringilla coelebs":2,"Troglodytes troglodytes":2,"Psittacula krameri":2,"Dendrocopos major":2,"Picus viridis":2,"Buteo buteo":2,"Ardea cinerea":2,"Apus apus":2,"Falco tinnunculus":3,"Strix aluco":3,"Alcedo atthis":3,"Dryocopus martius":3,"Falco peregrinus":4,"Aglais io":2,"Aglais urticae":2,"Gonepteryx rhamni":2,"Chrysoperla carnea":2,"Aeshna cyanea":2,"Macroglossum stellatarum":3,"Lucanus cervus":4,"Zoropsis spinimana":2,"Argiope bruennichi":3,"Ficaria verna":2,"Anemone nemorosa":2,"Cardamine pratensis":2,"Allium ursinum":2,"Arum maculatum":3,"Ophrys apifera":4,"Amanita muscaria":2,"Coprinus comatus":2,"Auricularia auricula-judae":2,"Fuligo septica":2,"Flammulina velutipes":3,"Erinaceus europaeus":2,"Talpa europaea":2,"Vulpes vulpes":3,"Pipistrellus pipistrellus":3,"Bufo bufo":2,"Rana temporaria":2,"Ichthyosaura alpestris":3,"Lacerta agilis":4,"Helix pomatia":2,"Ardea alba":2,"Cygnus atratus":3,"Prunella modularis":2,"Myocastor coypus":2,"Lissotriton vulgaris":2,"Typhaeus typhoeus":3,"Viscum album":2,"Ganoderma adspersum":2};
// Haustiere, Nutztiere und Menschen: werden weder unterschrieben noch gespeichert
const EXCLUDE = new Set(["Homo sapiens", "Felis catus", "Felis silvestris catus", "Canis familiaris", "Canis lupus familiaris", "Equus caballus", "Equus ferus caballus", "Equus asinus", "Equus africanus asinus", "Bos taurus", "Ovis aries", "Capra hircus", "Sus scrofa domesticus", "Gallus gallus", "Gallus gallus domesticus", "Meleagris gallopavo", "Anser anser domesticus", "Anas platyrhynchos domesticus", "Cavia porcellus", "Mesocricetus auratus", "Oryctolagus cuniculus domesticus", "Chinchilla lanigera", "Melopsittacus undulatus", "Serinus canaria", "Serinus canaria domestica", "Nymphicus hollandicus", "Carassius auratus", "Testudo hermanni", "Trachemys scripta", "Pogona vitticeps"]);
const CODE_RE = /^[A-Z]{3,8}-[2-9A-HJ-NP-Z]{5}$/;   // Forscher-Code, z. B. FUCHS-7K3MQ
const MAX_SAVE = 150000;                          // h\u00f6chstens 150 KB Spielstand je Spieler
const PTS = 'CASE r WHEN 4 THEN 120 WHEN 3 THEN 50 WHEN 2 THEN 20 ELSE 10 END';

const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept-Language',
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Antwort der Bilderkennung tolerant lesen
function predictions(j) {
  const arr = j.predictions || j.results || (Array.isArray(j) ? j : []);
  return arr.map(p => {
    const t = p.taxon || p.species || p.species_detail || p;
    return { sci: t.scientific_name || t.name_scientific || t.name, prob: +(p.probability ?? p.score ?? p.confidence ?? 0) };
  }).filter(p => typeof p.sci === 'string' && p.prob > 0);
}

let tableReady = false;
async function ensureTable(db) {
  if (tableReady) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS finds (
    id INTEGER PRIMARY KEY AUTOINCREMENT, school TEXT NOT NULL, sci TEXT NOT NULL, de TEXT, g TEXT, r INTEGER,
    prob REAL, lat REAL, lng REAL, created INTEGER, visible INTEGER, sig TEXT UNIQUE)`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_finds ON finds (school, visible)').run();
  for (const col of ['pid TEXT', 'name TEXT', 'cls TEXT']) {
    try { await db.prepare('ALTER TABLE finds ADD COLUMN ' + col).run(); } catch (e) { /* Spalte gibt es schon */ }
  }
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_rank ON finds (school, created)').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS players (
    pid TEXT PRIMARY KEY, school TEXT NOT NULL, code_hash TEXT UNIQUE NOT NULL, name TEXT, cls TEXT, data TEXT, updated INTEGER)`).run();
  await db.prepare('CREATE TABLE IF NOT EXISTS likes (school TEXT, from_pid TEXT, to_key TEXT, sci TEXT, created INTEGER, PRIMARY KEY (from_pid, to_key, sci))').run();
  tableReady = true;
}

async function proxy(req, url, env) {
  const headers = { 'Accept-Language': req.headers.get('Accept-Language') || 'de' };
  if (env.OBS_TOKEN) headers['Authorization'] = 'Bearer ' + env.OBS_TOKEN;
  const init = { method: req.method, headers };
  if (req.method === 'POST') { headers['Content-Type'] = req.headers.get('Content-Type'); init.body = await req.arrayBuffer(); }
  return fetch('https://observation.org' + url.pathname + url.search, init);
}

// ===== Nahrungsnetz-Duell: Regeln =====
const TURN_MS = 45000, GONE_MS = 60000, DUEL_PAIR_DAY = 3;
// Werte je Kategorie: Lebenspunkte, Angriff, Tempo, Angriff, Spezial
const DT = {
  B: { hp: 80, atk: 20, spd: 9, move: 'Schnabelhieb', spec: 'Sturzflug' },
  I: { hp: 70, atk: 16, spd: 8, move: 'Kieferbiss', spec: 'Schwarmangriff' },
  S: { hp: 72, atk: 18, spd: 7, move: 'Giftbiss', spec: 'Netzfalle' },
  P: { hp: 115, atk: 15, spd: 3, move: 'Dornenranke', spec: 'Photosynthese' },
  F: { hp: 95, atk: 16, spd: 2, move: 'Sporensto\u00df', spec: 'Giftsporen' },
  M: { hp: 95, atk: 20, spd: 6, move: 'Krallenhieb', spec: 'Kraftakt' },
  A: { hp: 85, atk: 17, spd: 5, move: 'Zungenschuss', spec: 'Froschsprung' },
  W: { hp: 92, atk: 14, spd: 1, move: 'Raspelzunge', spec: 'Schneckenhaus' },
};
// Naturkarten: Pflanzen und Pilze, Wirkung passend zu echten Merkmalen
const CARDS = {
  'Bellis perennis': { de: 'G\u00e4nsebl\u00fcmchen', fx: 'regen', v: 0.08, n: 3 },
  'Taraxacum officinale': { de: 'L\u00f6wenzahn', fx: 'nectar' },
  'Urtica dioica': { de: 'Gro\u00dfe Brennnessel', fx: 'boost', v: 1.6 },
  'Plantago lanceolata': { de: 'Spitzwegerich', fx: 'heal', v: 0.3, clean: 1 },
  'Quercus robur': { de: 'Stieleiche', fx: 'guard', n: 2 },
  'Fagus sylvatica': { de: 'Rotbuche', fx: 'heal', v: 0.2 },
  'Acer pseudoplatanus': { de: 'Bergahorn', fx: 'fast', n: 3 },
  'Hedera helix': { de: 'Efeu', fx: 'dodge' },
  'Ficaria verna': { de: 'Scharbockskraut', fx: 'heal', v: 0.25 },
  'Anemone nemorosa': { de: 'Buschwindr\u00f6schen', fx: 'ready' },
  'Cardamine pratensis': { de: 'Wiesen-Schaumkraut', fx: 'dodge', v: 0.1 },
  'Allium ursinum': { de: 'B\u00e4rlauch', fx: 'heal', v: 0.15, clean: 1 },
  'Arum maculatum': { de: 'Gefleckter Aronstab', fx: 'trap' },
  'Ophrys apifera': { de: 'Bienen-Ragwurz', fx: 'blind' },
  'Viscum album': { de: 'Laubholz-Mistel', fx: 'drain', v: 0.15 },
  'Trametes versicolor': { de: 'Schmetterlings-Tramete', fx: 'break', v: 0.12 },
  'Amanita muscaria': { de: 'Fliegenpilz', fx: 'poison', n: 3 },
  'Coprinus comatus': { de: 'Schopf-Tintling', fx: 'blind' },
  'Auricularia auricula-judae': { de: 'Judasohr', fx: 'guard', n: 1 },
  'Fuligo septica': { de: 'Gelbe Lohbl\u00fcte', fx: 'slow', n: 2 },
  'Flammulina velutipes': { de: 'Samtfu\u00df-R\u00fcbling', fx: 'guard', n: 2 },
  'Coprinellus micaceus': { de: 'Glimmer-Tintling', fx: 'blind' },
  'Ganoderma adspersum': { de: 'Wulstiger Lackporling', fx: 'regen', v: 0.06, n: 4 },
  'Stereum hirsutum': { de: 'Striegeliger Schichtpilz', fx: 'guard', n: 1, v: 0.1 },
  'Xanthoria parietina': { de: 'Gew\u00f6hnliche Gelbflechte', fx: 'team', v: 0.15 },
};
// Artendaten f\u00fcr Wissensfragen: [Name, wiss. Name, Gruppe, Lebensraum, Wusstest du?]
const QDATA = [["Hornisse", "Vespa crabro", "I", "Waldr\u00e4nder, hohle B\u00e4ume, Dachb\u00f6den", "Hornissen sind friedlicher als Wespen \u2013 und sie fangen viele Fliegen und M\u00fccken."], ["Amsel", "Turdus merula", "B", "Rasen, Hecken", "Nur das M\u00e4nnchen ist schwarz mit gelbem Schnabel, das Weibchen ist braun."], ["Kohlmeise", "Parus major", "B", "B\u00e4ume, Nistk\u00e4sten", "Sie kann \u00fcber 40 verschiedene Rufe und Gesangsstrophen."], ["Blaumeise", "Cyanistes caeruleus", "B", "B\u00e4ume, Futterstellen", "Sie turnt oft kopf\u00fcber an d\u00fcnnen Zweigen."], ["Rotkehlchen", "Erithacus rubecula", "B", "Geb\u00fcsch, Laub", "Rotkehlchen singen auch im Winter, um ihr Revier zu verteidigen."], ["Haussperling", "Passer domesticus", "B", "Geb\u00e4ude, Schulhof", "Spatzen nehmen gern Staubb\u00e4der, um Federparasiten loszuwerden."], ["Ringeltaube", "Columba palumbus", "B", "B\u00e4ume, Wiesen", "Sie ist die gr\u00f6\u00dfte Taube Europas und hat einen wei\u00dfen Halsfleck."], ["Rabenkr\u00e4he", "Corvus corone", "B", "Wiesen, Sportplatz", "Kr\u00e4hen k\u00f6nnen Gesichter von Menschen wiedererkennen."], ["Elster", "Pica pica", "B", "B\u00e4ume, Rasen", "Elstern erkennen sich selbst im Spiegel."], ["Buchfink", "Fringilla coelebs", "B", "B\u00e4ume, Parks", "Sein Gesang endet mit einem typischen Schn\u00f6rkel."], ["Zaunk\u00f6nig", "Troglodytes troglodytes", "B", "Dichtes Geb\u00fcsch", "Einer der kleinsten V\u00f6gel Europas, aber sehr laut."], ["Halsbandsittich", "Psittacula krameri", "B", "Parks, hohe B\u00e4ume", "Diese Papageien leben wild am Rhein, z. B. in D\u00fcsseldorf und K\u00f6ln."], ["Buntspecht", "Dendrocopos major", "B", "Alte B\u00e4ume", "Er trommelt bis zu 20-mal pro Sekunde gegen Holz."], ["Gr\u00fcnspecht", "Picus viridis", "B", "Rasen, Streuobstwiesen", "Er sucht am Boden nach Ameisen, seiner Lieblingsnahrung."], ["M\u00e4usebussard", "Buteo buteo", "B", "Felder, Zaunpf\u00e4hle", "Er sitzt oft lange auf Pf\u00e4hlen und wartet auf M\u00e4use."], ["Graureiher", "Ardea cinerea", "B", "Teiche, Felder", "Er steht oft minutenlang reglos und lauert auf Beute."], ["Mauersegler", "Apus apus", "B", "Himmel \u00fcber Geb\u00e4uden", "Mauersegler schlafen sogar im Flug."], ["Turmfalke", "Falco tinnunculus", "B", "Kircht\u00fcrme, Felder", "Er kann im \u201eR\u00fcttelflug\u201c an einer Stelle in der Luft stehen."], ["Waldkauz", "Strix aluco", "B", "Alte B\u00e4ume, nachts", "Das bekannte \u201eHuhu-huhuhu\u201c stammt meist vom M\u00e4nnchen."], ["Eisvogel", "Alcedo atthis", "B", "Klare B\u00e4che, Teiche", "Er st\u00fcrzt sich kopf\u00fcber ins Wasser, um Fische zu fangen."], ["Schwarzspecht", "Dryocopus martius", "B", "W\u00e4lder mit alten Buchen", "Der gr\u00f6\u00dfte Specht Europas, so gro\u00df wie eine Kr\u00e4he."], ["Wanderfalke", "Falco peregrinus", "B", "Hohe Geb\u00e4ude, Br\u00fccken", "Im Sturzflug ist er eines der schnellsten Tiere der Welt."], ["Siebenpunkt-Marienk\u00e4fer", "Coccinella septempunctata", "I", "Wiesen, Brennnesseln", "Eine Larve frisst Hunderte Blattl\u00e4use."], ["Asiatischer Marienk\u00e4fer", "Harmonia axyridis", "I", "Fenster, Hausw\u00e4nde", "Er wurde eingeschleppt und hat sehr unterschiedliche Muster."], ["Westliche Honigbiene", "Apis mellifera", "I", "Bl\u00fcten", "Bienen zeigen sich mit einem Schw\u00e4nzeltanz, wo es Futter gibt."], ["Dunkle Erdhummel", "Bombus terrestris", "I", "Bl\u00fcten, B\u00f6schungen", "Hummeln fliegen schon bei k\u00fchlen Temperaturen."], ["Gemeine Feuerwanze", "Pyrrhocoris apterus", "I", "Am Fu\u00df von Linden", "Sie sitzen oft in gro\u00dfen Gruppen an Baumst\u00e4mmen."], ["Hain-Schwebfliege", "Episyrphus balteatus", "I", "Bl\u00fcten", "Sie sieht aus wie eine Wespe, ist aber harmlos."], ["Tagpfauenauge", "Aglais io", "I", "Brennnesseln, Bl\u00fcten", "Die Augenflecken auf den Fl\u00fcgeln erschrecken Fressfeinde."], ["Kleiner Fuchs", "Aglais urticae", "I", "Brennnesseln, Bl\u00fcten", "Seine Raupen leben auf Brennnesseln."], ["Zitronenfalter", "Gonepteryx rhamni", "I", "Waldr\u00e4nder, G\u00e4rten", "Er \u00fcberwintert ungesch\u00fctzt im Freien und kann einfrieren, ohne zu sterben."], ["Gemeine Florfliege", "Chrysoperla carnea", "I", "Pflanzen, im Winter in Geb\u00e4uden", "Ihre Larven hei\u00dfen \u201eBlattlausl\u00f6wen\u201c."], ["Blaugr\u00fcne Mosaikjungfer", "Aeshna cyanea", "I", "Teiche, Waldwege", "Libellen k\u00f6nnen in alle Richtungen fliegen, auch r\u00fcckw\u00e4rts."], ["Taubenschw\u00e4nzchen", "Macroglossum stellatarum", "I", "Bl\u00fcten, Balkonk\u00e4sten", "Ein Schmetterling, der wie ein Kolibri vor Bl\u00fcten schwebt."], ["Hirschk\u00e4fer", "Lucanus cervus", "I", "Alte Eichen, abends", "Die Larven leben bis zu f\u00fcnf Jahre im Totholz."], ["Nosferatu-Spinne", "Zoropsis spinimana", "S", "Hausw\u00e4nde, Keller, Wohnungen", "Sie stammt aus dem Mittelmeerraum und breitet sich seit einigen Jahren in Deutschland aus. Sie baut kein Fangnetz, sondern jagt umherlaufend."], ["Gartenkreuzspinne", "Araneus diadematus", "S", "Hecken, Z\u00e4une", "Auf dem R\u00fccken tr\u00e4gt sie ein helles Kreuz aus Punkten."], ["Kellerassel", "Porcellio scaber", "S", "Unter Steinen, Totholz", "Asseln sind keine Insekten, sondern mit Krebsen verwandt."], ["Wespenspinne", "Argiope bruennichi", "S", "Hohe Wiesen", "Ihr Netz hat oft ein auff\u00e4lliges Zickzackband."], ["G\u00e4nsebl\u00fcmchen", "Bellis perennis", "P", "Rasen", "Es bl\u00fcht fast das ganze Jahr, sogar im Winter."], ["L\u00f6wenzahn", "Taraxacum officinale", "P", "Wiesen, Pflasterritzen", "Eine \u201ePusteblume\u201c besteht aus \u00fcber 100 Fr\u00fcchten mit Flugschirm."], ["Gro\u00dfe Brennnessel", "Urtica dioica", "P", "Wegr\u00e4nder", "Futterpflanze f\u00fcr \u00fcber 40 Schmetterlingsarten."], ["Spitzwegerich", "Plantago lanceolata", "P", "Wiesen, Wege", "Der Saft der Bl\u00e4tter lindert Juckreiz bei M\u00fcckenstichen."], ["Stieleiche", "Quercus robur", "P", "Schulhof, Parks", "Eine Eiche kann mehrere Hundert Jahre alt werden."], ["Rotbuche", "Fagus sylvatica", "P", "Wald, Parks", "Ohne den Menschen w\u00e4re Deutschland gro\u00dfteils Buchenwald."], ["Bergahorn", "Acer pseudoplatanus", "P", "Parks, Schulhof", "Seine Fr\u00fcchte drehen sich beim Fallen wie Propeller."], ["Efeu", "Hedera helix", "P", "Mauern, Baumst\u00e4mme", "Er bl\u00fcht erst im Herbst und ist dann wichtiges Insektenfutter."], ["Scharbockskraut", "Ficaria verna", "P", "Feuchte Geb\u00fcsche", "Eine der ersten Fr\u00fchlingsblumen mit gl\u00e4nzend gelben Bl\u00fcten."], ["Buschwindr\u00f6schen", "Anemone nemorosa", "P", "Laubwald", "Es bl\u00fcht, bevor die B\u00e4ume Bl\u00e4tter haben und Schatten werfen."], ["Wiesen-Schaumkraut", "Cardamine pratensis", "P", "Feuchte Wiesen", "Die \u201eSpucke\u201c an den St\u00e4ngeln stammt von Schaumzikaden-Larven."], ["B\u00e4rlauch", "Allium ursinum", "P", "Feuchter Laubwald", "Riecht nach Knoblauch, \u00e4hnelt aber giftigen Pflanzen. Nie ohne Expertin pfl\u00fccken!"], ["Gefleckter Aronstab", "Arum maculatum", "P", "Schattiger Laubwald", "Er lockt Fliegen in eine Kesselfalle zur Best\u00e4ubung. Giftig!"], ["Bienen-Ragwurz", "Ophrys apifera", "P", "Magerrasen, Brachen", "Eine Orchidee, deren Bl\u00fcte wie eine Biene aussieht."], ["Schmetterlings-Tramete", "Trametes versicolor", "F", "Totholz, Baumst\u00fcmpfe", "Die bunten Ringe erinnern an einen Truthahnschwanz."], ["Fliegenpilz", "Amanita muscaria", "F", "Unter Birken", "Giftig! Er lebt in Partnerschaft mit Baumwurzeln."], ["Schopf-Tintling", "Coprinus comatus", "F", "Rasen, Wegr\u00e4nder", "Alte Pilze zerflie\u00dfen zu schwarzer \u201eTinte\u201c."], ["Judasohr", "Auricularia auricula-judae", "F", "Holunder\u00e4ste", "F\u00fchlt sich an wie ein weiches Ohr."], ["Gelbe Lohbl\u00fcte", "Fuligo septica", "F", "Rindenmulch", "Ein Schleimpilz, der langsam \u00fcber den Boden kriechen kann."], ["Samtfu\u00df-R\u00fcbling", "Flammulina velutipes", "F", "Totholz, im Winter", "Ein Winterpilz, der Frost \u00fcbersteht."], ["Eichh\u00f6rnchen", "Sciurus vulgaris", "M", "B\u00e4ume, Parks", "Es vergisst viele seiner Nussverstecke und pflanzt so neue B\u00e4ume."], ["Wildkaninchen", "Oryctolagus cuniculus", "M", "Gr\u00fcnfl\u00e4chen, B\u00f6schungen", "Kaninchen leben in gro\u00dfen unterirdischen Bauen."], ["Igel", "Erinaceus europaeus", "M", "Hecken, Laubhaufen", "Ein Igel hat etwa 6.000 bis 8.000 Stacheln."], ["Maulwurf (H\u00fcgel)", "Talpa europaea", "M", "Rasen, Sportplatz", "H\u00fcgel z\u00e4hlen als Spur. Maulw\u00fcrfe sind fast blind."], ["Rotfuchs", "Vulpes vulpes", "M", "Stadtr\u00e4nder, abends", "F\u00fcchse leben inzwischen auch mitten in St\u00e4dten."], ["Zwergfledermaus", "Pipistrellus pipistrellus", "M", "Laternen, D\u00e4mmerung", "Sie orientiert sich mit Ultraschall-Rufen."], ["Erdkr\u00f6te", "Bufo bufo", "A", "Teiche, feuchte Ecken", "Im Fr\u00fchling wandern Kr\u00f6ten zu ihrem Geburtsgew\u00e4sser zur\u00fcck."], ["Grasfrosch", "Rana temporaria", "A", "Teiche, Wiesen", "Er laicht schon im Februar oder M\u00e4rz."], ["Bergmolch", "Ichthyosaura alpestris", "A", "Teiche, T\u00fcmpel", "Der Bauch ist leuchtend orange und ungefleckt."], ["Zauneidechse", "Lacerta agilis", "A", "Sonnige B\u00f6schungen", "M\u00e4nnchen haben zur Paarungszeit gr\u00fcne Flanken."], ["Hain-Schnirkelschnecke", "Cepaea nemoralis", "W", "Hecken, Wiesen", "Das Geh\u00e4use hat einen dunkelbraunen Rand an der \u00d6ffnung."], ["Weinbergschnecke", "Helix pomatia", "W", "Kalkreiche G\u00e4rten", "Im Winter verschlie\u00dft sie ihr Haus mit einem Kalkdeckel."], ["Silberreiher", "Ardea alba", "B", "Felder, Ufer", "Ganz wei\u00df und fast so gro\u00df wie ein Graureiher. Fr\u00fcher war er in Deutschland eine Seltenheit."], ["Nilgans", "Alopochen aegyptiaca", "B", "Teiche, Parks", "Sie stammt aus Afrika und hat sich bei uns aus Tierhaltungen ausgebreitet."], ["Trauerschwan", "Cygnus atratus", "B", "Parkteiche", "Ein schwarzer Schwan aus Australien, bei uns meist aus Haltungen entflogen."], ["Heckenbraunelle", "Prunella modularis", "B", "Hecken, Geb\u00fcsch", "Sieht aus wie ein Spatz, hat aber einen d\u00fcnnen Insektenfresser-Schnabel."], ["Nutria", "Myocastor coypus", "M", "Ufer, Parkteiche", "Stammt aus S\u00fcdamerika. Man erkennt sie an den orangefarbenen Nagez\u00e4hnen."], ["Teichmolch", "Lissotriton vulgaris", "A", "Teiche, feuchte Verstecke", "Unser h\u00e4ufigster Molch. Den Winter verbringt er versteckt an Land."], ["Stierk\u00e4fer", "Typhaeus typhoeus", "I", "Sandige Wege, Heide", "Das M\u00e4nnchen tr\u00e4gt drei nach vorn gerichtete H\u00f6rner."], ["Gro\u00dfer Frostspanner", "Erannis defoliaria", "I", "Laubb\u00e4ume, Laternen", "Ein Nachtfalter des Winters. Die Weibchen haben keine Fl\u00fcgel."], ["Kleiner Frostspanner", "Operophtera brumata", "I", "Laubb\u00e4ume, Laternen", "Die flugunf\u00e4higen Weibchen klettern zur Eiablage die St\u00e4mme hoch."], ["Achateule", "Phlogophora meticulosa", "I", "G\u00e4rten, Hausw\u00e4nde", "Ein Nachtfalter, der in Ruhe wie ein welkes Blatt aussieht."], ["Platanen-Netzwanze", "Corythucha ciliata", "I", "Unter Platanenrinde", "Winzige Wanze mit Fl\u00fcgeln wie feine Spitze."], ["Gro\u00dfe Zitterspinne", "Pholcus phalangioides", "S", "Zimmerecken, Keller", "Bei St\u00f6rung l\u00e4sst sie sich mitsamt Netz schnell zittern."], ["Br\u00fcckenkreuzspinne", "Larinioides sclopetarius", "S", "Gel\u00e4nder, Br\u00fccken", "Sie baut gern an Lampen und Gel\u00e4ndern, wo viele Insekten fliegen."], ["Gemeine Streifenassel", "Philoscia muscorum", "S", "Laub, Moos", "Eine flinke Assel mit dunklem Streifen auf dem R\u00fccken."], ["Gefleckte Weinbergschnecke", "Cornu aspersum", "W", "G\u00e4rten, Mauern", "Kleiner als die Weinbergschnecke, mit braun gemustertem Haus."], ["Laubholz-Mistel", "Viscum album", "P", "Kronen von Pappeln und Obstb\u00e4umen", "Sie zapft als Halbschmarotzer B\u00e4ume an. V\u00f6gel verbreiten ihre klebrigen Samen."], ["Glimmer-Tintling", "Coprinellus micaceus", "F", "Baumst\u00fcmpfe", "Junge H\u00fcte glitzern wie mit Glimmer bestreut."], ["Wulstiger Lackporling", "Ganoderma adspersum", "F", "St\u00e4mme alter B\u00e4ume", "Er w\u00e4chst \u00fcber viele Jahre am Stamm weiter."], ["Striegeliger Schichtpilz", "Stereum hirsutum", "F", "Totholz", "Bildet gelb-orange, behaarte Konsolen."], ["Gew\u00f6hnliche Gelbflechte", "Xanthoria parietina", "F", "Baumrinde, Mauern", "Flechten sind eine Partnerschaft aus Pilz und Alge."]];
const QBY = new Map(QDATA.map(r => [r[1], r]));
const SHN = { B: 'V\u00f6gel', I: 'Insekten', S: 'Spinnen & Asseln', P: 'Pflanzen', F: 'Pilze & Flechten', M: 'S\u00e4ugetiere', A: 'Amphibien & Reptilien', W: 'Schnecken' };
const pickN = (arr, n) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const wordsOf = t => new Set(String(t).toLowerCase().split(/[^a-z\u00e4\u00f6\u00fc\u00df]+/).filter(w => w.length > 3));
const TURN_ASK = 40000, TURN_ANSWER = 35000;
const RNQ = ['', 'H\u00e4ufig', 'Verbreitet', 'Selten', 'Sehr selten'];
const tok = n => String(n).toLowerCase().split(/[\s\-]+/).filter(w => w.length > 3);
function simQ(a, b) {
  let x = 0; if (a[2] === b[2]) x += 3;
  if (a[1].split(' ')[0] === b[1].split(' ')[0]) x += 5;
  const ta = tok(a[0]), tb = tok(b[0]);
  if (ta.some(w => tb.some(v => v === w || (w.length > 4 && v.length > 4 && w.slice(-5) === v.slice(-5))))) x += 4;
  if (a[3] && b[3]) { const w = wordsOf(a[3]); if ([...wordsOf(b[3])].some(y => w.has(y))) x += 1; }
  return x + Math.random() * 2.5;
}
const similar = (row, n, filt) => QDATA.filter(r => r[1] !== row[1] && r[0] !== row[0] && (!filt || filt(r))).map(r => [simQ(row, r), r]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
const names = (row, t) => { const s = String(t).toLowerCase(); return tok(row[0]).some(w => s.includes(w.slice(0, 5)) || (w.length > 6 && s.includes(w.slice(-6)))); };
function makeQ(row, g, de, type) {
  let text, right, wrong = [], sci = null, about = row ? row[0] : de;
  if (row && type === 'snd' && row[2] === 'B') {
    text = 'Welcher Vogel ist hier zu h\u00f6ren?'; right = row[0]; wrong = pickN(similar(row, 6, r => r[2] === 'B'), 3).map(r => r[0]); sci = row[1];
  } else if (row && type === 'img') {
    text = 'Welche Art ist auf dem Foto?'; right = row[0]; wrong = pickN(similar(row, 5), 3).map(r => r[0]); sci = row[1];
  } else if (row && type === 'sci') {
    text = `Wie lautet der wissenschaftliche Name von ${row[0]}?`; right = row[1]; wrong = pickN(similar(row, 5), 3).map(r => r[1]); about = row[0];
  } else if (row && type === 'hab' && row[3]) {
    const w = wordsOf(row[3]);
    const pool = [...new Set(similar(row, 40, r => r[3] && r[3] !== row[3] && ![...wordsOf(r[3])].some(x => w.has(x))).map(r => r[3]))].slice(0, 6);
    if (pool.length >= 3) { text = `Wo findest du ${row[0]} am ehesten?`; right = row[3]; wrong = pickN(pool, 3); }
  } else if (row && type === 'rhab' && row[3]) {
    const w = wordsOf(row[3]);
    const pool = similar(row, 6, r => r[3] && ![...wordsOf(r[3])].some(x => w.has(x)));
    if (pool.length >= 3) { text = `Welche Art findest du am ehesten hier: ${row[3]}?`; right = row[0]; wrong = pickN(pool, 3).map(r => r[0]); about = 'Lebensraum'; }
  } else if (row && type === 'fact' && row[4]) {
    const pool = [...new Set(similar(row, 30, r => r[4] && r[4] !== row[4] && !names(r, r[4])).map(r => r[4]))].slice(0, 6);
    if (pool.length >= 3) { text = `Was stimmt \u00fcber ${row[0]}?`; right = row[4]; wrong = pickN(pool, 3); }
  } else if (row && type === 'rfact' && row[4] && !names(row, row[4])) {
    text = `Zu welcher Art passt das? \u201e${row[4]}\u201c`; right = row[0]; wrong = pickN(similar(row, 5), 3).map(r => r[0]); about = 'Steckbrief';
  } else if (row && type === 'rare') {
    const r = RARITY[row[1]] || 1; text = `Wie h\u00e4ufig ist ${row[0]} bei uns?`; right = RNQ[r]; wrong = [1, 2, 3, 4].filter(x => x !== r).map(x => RNQ[x]);
  } else if (row && type === 'tf' && row[4]) {
    const lie = Math.random() < 0.55; let st = row[4];
    if (lie) { const o = similar(row, 4, r => r[4] && !names(r, r[4]))[0]; if (o) st = o[4]; }
    text = `Stimmt das? ${row[0]}: \u201e${st}\u201c`; right = st !== row[4] ? 'Stimmt nicht' : 'Stimmt'; wrong = [right === 'Stimmt' ? 'Stimmt nicht' : 'Stimmt'];
  }
  if (!text && row && row[4] && !names(row, row[4])) return makeQ(row, g, de, 'rfact');
  if (!text && row) return makeQ(row, g, de, 'img');
  if (!text) { const gg = g; text = `Zu welcher Gruppe geh\u00f6rt ${de}?`; right = SHN[gg]; wrong = pickN(Object.keys(SHN).filter(k => k !== gg), 3).map(k => SHN[k]); type = 'grp'; }
  const opts = pickN([right, ...wrong], 4);
  return { type, text, opts, sci, sp: row ? row[1] : null, about, ans: opts.indexOf(right), key: type + '|' + (row ? row[1] : de) };
}
const QTYPES = ['img', 'rfact', 'rfact', 'hab', 'rhab', 'fact', 'fact', 'tf', 'tf', 'sci', 'rare', 'img', 'snd', 'snd'];
const QBIRDS = QDATA.filter(r => r[2] === 'B');
function genOffers(s, i) {
  // 3 verschiedene Frage-Karten, ohne Wiederholung im selben Duell
  const me = s.p[i], op = s.p[1 - i];
  s.qseen = s.qseen || [[], []]; const seen = new Set(s.qseen[i]);
  const own = me.team.filter(t => t.hp > 0 && QBY.get(t.sci)).map(t => QBY.get(t.sci));
  const opp = op.team[op.act] && QBY.get(op.team[op.act].sci);
  const out = [], usedSci = new Set(), usedTy = new Set();
  for (let guard = 0; out.length < 3 && guard < 120; guard++) {
    const roll = Math.random();
    let row = roll < 0.15 && own.length ? pickN(own, 1)[0] : roll < 0.27 && opp ? opp : pickN(QDATA, 1)[0];
    if (!row || usedSci.has(row[1])) continue;
    let ty = out.length === 0 && Math.random() < 0.45 ? 'img' : pickN(QTYPES, 1)[0];
    if (ty === 'snd' && row[2] !== 'B') { const b = pickN(QBIRDS.filter(r => !usedSci.has(r[1])), 1)[0]; if (!b) continue; row = b; }
    if (usedTy.has(ty) && guard < 80) continue;
    if (seen.has(ty + '|' + row[1]) && guard < 100) continue;
    const q = makeQ(row, row[2], row[0], ty);
    if (seen.has(q.key) && guard < 100) continue;
    q.from = own.includes(row) ? 'dein Team' : row === opp ? 'gegnerisches Tier' : 'ArtenDex';
    usedSci.add(row[1]); usedTy.add(q.type); out.push(q);
  }
  out.forEach(q => s.qseen[i].push(q.key));
  if (s.qseen[i].length > 400) s.qseen[i] = s.qseen[i].slice(-300);
  s.offers = s.offers || [null, null]; s.offers[i] = out;
}
function startAsk(s, now) {
  s.phase = 'ask'; s.acts = [null, null]; s.ans = [null, null]; s.q = [null, null];
  genOffers(s, 0); genOffers(s, 1); s.deadline = now + TURN_ASK;
}
function hitFrom(s, k, power) {
  const A = s.p[k], a = A.team[A.act];
  if (!a || a.hp <= 0) return;
  if (a.st.trap) { delete a.st.trap; s.log.push({ t: 'trap', w: k, a: a.de }); return; }
  s.log.push({ t: 'move', w: k, a: a.de, g: a.g, name: DT[a.g].move });
  hit(s, k, power);
}
const speedOrder = s => { const sp = k => { const t = s.p[k].team[s.p[k].act]; return t.spd + (t.st.fast ? 10 : 0) - (t.st.slow ? 10 : 0) + Math.random() * 0.5; }; return sp(0) >= sp(1) ? [0, 1] : [1, 0]; };
// Schritt 1 beendet: Wechsel, Naturkarten, Fragen verteilen
function resolveAsk(s, now) {
  s.log.push({ t: 'turn', n: s.turn });
  for (const k of [0, 1]) { const a = s.acts[k], P = s.p[k]; if (a.swap >= 0 && P.team[a.swap] && P.team[a.swap].hp > 0 && a.swap !== P.act) { P.act = a.swap; s.log.push({ t: 'swap', w: k, a: P.team[a.swap].de }); } }
  for (const k of speedOrder(s)) { const a = s.acts[k]; if (a.card >= 0) { playCard(s, k, a.card); for (const j of [0, 1]) autoSwap(s, j); } }
  for (const k of [0, 1]) { const q = s.offers[1 - k][s.acts[1 - k].pick] || s.offers[1 - k][0]; s.q[k] = q; s.log.push({ t: 'ask', w: 1 - k, to: k, text: q.text, about: q.type === 'img' ? '' : q.about, type: q.type }); }
  s.phase = 'answer'; s.deadline = now + TURN_ANSWER; s.ev = (s.ev || 0) + 1;
  const a0 = alive(s.p[0]), a1 = alive(s.p[1]);
  if (!a0 || !a1) finish(s, a0 ? 0 : a1 ? 1 : -1, 'besiegt');
}
// Schritt 2 beendet: richtig = dein Tier trifft, falsch = du wirst getroffen
function resolveAnswer(s, now) {
  for (const k of speedOrder(s)) {
    const q = s.q[k], ans = s.ans[k], ok = ans === q.ans;
    s.log.push({ t: 'quiz', w: k, a: s.p[k].team[s.p[k].act].de, ok, q: q.text, about: q.about, right: q.opts[q.ans], chosen: ans >= 0 ? q.opts[ans] : null });
    if (ok) { const t = s.p[k].team[s.p[k].act]; if (t) t.ex = (t.ex || 0) + 4; } if (ok) hitFrom(s, k, 1.6); else hitFrom(s, 1 - k, 1.35);
    for (const j of [0, 1]) autoSwap(s, j);
    if (!alive(s.p[0]) || !alive(s.p[1])) break;
  }
  for (const k of [0, 1]) {
    const P = s.p[k], a = P.team[P.act];
    if (a && a.hp > 0) {
      if (a.st.poison) { const d = Math.max(1, Math.round(a.max * 0.08)); a.hp = Math.max(0, a.hp - d); a.st.poison--; if (!a.st.poison) delete a.st.poison; s.log.push({ t: 'poison', w: k, a: a.de, dmg: d, hp: a.hp, max: a.max }); }
      if (a.st.regen && a.hp > 0) { const h = Math.max(1, Math.round(a.max * a.st.regenV)); const o = a.hp; a.hp = Math.min(a.max, a.hp + h); if (a.hp > o) s.log.push({ t: 'regen', w: k, a: a.de, h: a.hp - o, hp: a.hp, max: a.max }); a.st.regen--; if (!a.st.regen) { delete a.st.regen; delete a.st.regenV; } }
      if (a.st.shell) { a.st.shell--; if (!a.st.shell) delete a.st.shell; }
      for (const x of ['fast', 'slow']) if (a.st[x]) { a.st[x]--; if (!a.st[x]) delete a.st[x]; }
    }
    autoSwap(s, k);
  }
  s.turn++; s.ev = (s.ev || 0) + 1;
  const a0 = alive(s.p[0]), a1 = alive(s.p[1]);
  if (!a0 || !a1) finish(s, a0 ? 0 : a1 ? 1 : -1, 'besiegt');
  else if (s.turn > 30) { const hp = k => s.p[k].team.reduce((x, t) => x + t.hp / t.max, 0); finish(s, hp(0) > hp(1) ? 0 : hp(1) > hp(0) ? 1 : -1, 'Zeitlimit'); }
  else startAsk(s, now);
}
const CHARS = ['figur', 'wanderer', 'vogel', 'botanik', 'insekt', 'foto', 'hueterin'];
const ANIMALS = 'BISMAW'.split('').concat(['A']);
const hashVar = t => { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 0.92 + (h % 1000) / 1000 * 0.16; };
// Wer frisst wen? (echtes Nahrungsnetz, vereinfacht)
const EATS = { B: ['I', 'S', 'W', 'A', 'M'], A: ['I', 'S', 'W'], M: ['I', 'W', 'B'], S: ['I'], I: ['P'], W: ['P', 'F'], F: ['P'], P: [] };
const effMult = (a, d) => (EATS[a].includes(d) ? 2 : 1) * (EATS[d].includes(a) ? 0.5 : 1);
const alive = p => p.team.some(t => t.hp > 0);
const MONMAX = 10, lvOf = xp => Math.min(MONMAX, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 30)));
const lvXP = lv => 30 * (lv - 1) * (lv - 1);
function awardXP(s) {
  s.gain = s.p.map((P, k) => P.bot ? [] : P.team.filter(t => !t.starter).map(t => {
    const base = (t.ex || 0) + (t.on ? 8 : 0) + (s.winner === k && t.on ? 12 : 0);
    const g = Math.round(base * (s.bot ? 0.7 : 1)), x0 = t.xp0 || 0, x1 = x0 + g;
    return { sci: t.sci, de: t.de, g, xp: x1, lv0: lvOf(x0), lv: lvOf(x1), nxt: lvXP(lvOf(x1) + 1), cur: lvXP(lvOf(x1)) };
  }));
}
function finish(s, winner, why) { s.status = 'end'; s.winner = winner; s.log.push({ t: 'end', w: winner, why }); s.ev = (s.ev || 0) + 1; }
function hit(s, ai, power, opt = {}) {
  const A = s.p[ai], D = s.p[1 - ai], a = A.team[A.act], d = D.team[D.act];
  if (!a || !d || a.hp <= 0 || d.hp <= 0) return 0;
  if (a.st.blind) { delete a.st.blind; s.log.push({ t: 'blinded', w: ai, a: a.de }); return 0; }
  if (d.st.jump) { const why = d.st.jump === 2 ? 'versteckt sich' : 'springt weg'; delete d.st.jump; s.log.push({ t: 'dodge', w: ai, a: a.de, d: d.de, why }); return 0; }
  if (d.g === 'B' && Math.random() < 0.12 && !opt.sure) { s.log.push({ t: 'dodge', w: ai, a: a.de, d: d.de, why: 'fliegt davon' }); return 0; }
  const m = effMult(a.g, d.g), crit = Math.random() < 0.08 ? 1.5 : 1, shell = d.st.shell ? 0.5 : 1, boost = a.st.boost || 1;
  if (a.st.boost) delete a.st.boost;
  const dmg = Math.max(1, Math.round(a.atk * power * m * crit * shell * boost * (0.85 + Math.random() * 0.15)));
  d.hp = Math.max(0, d.hp - dmg); a.ex = (a.ex || 0) + 5 + (d.hp <= 0 ? 10 : 0); a.on = 1; d.on = 1;
  s.log.push({ t: 'hit', w: ai, a: a.de, d: d.de, ag: a.g, dg: d.g, dmg, m, crit: crit > 1, shell: shell < 1, hp: d.hp, max: d.max });
  return dmg;
}
function doAction(s, ai, act) {
  const A = s.p[ai], a = A.team[A.act];
  if (!a || a.hp <= 0) return;
  if (act.t === 'swap') return;
  if (act.t === 'card') { playCard(s, ai, act.i); return; }
  if (a.st.trap) { delete a.st.trap; s.log.push({ t: 'trap', w: ai, a: a.de }); return; }
  const T = DT[a.g];
  if (act.t === 'spec' && a.cd === 0) {
    a.cd = 3;
    s.log.push({ t: 'spec', w: ai, a: a.de, g: a.g, name: T.spec });
    switch (a.g) {
      case 'B': if (Math.random() < 0.75) hit(s, ai, 1.8); else s.log.push({ t: 'miss', w: ai, a: a.de }); break;
      case 'I': for (let k = 0; k < 3; k++) hit(s, ai, 0.55, { sure: k > 0 }); break;
      case 'S': { hit(s, ai, 0.6); const d = s.p[1 - ai].team[s.p[1 - ai].act]; if (d && d.hp > 0 && Math.random() < 0.6) { d.st.trap = 1; s.log.push({ t: 'trapped', w: ai, d: d.de }); } break; }
      case 'P': { const h = Math.round(a.max * 0.35); a.hp = Math.min(a.max, a.hp + h); s.log.push({ t: 'heal', w: ai, a: a.de, h, hp: a.hp, max: a.max }); break; }
      case 'F': { hit(s, ai, 0.4); const d = s.p[1 - ai].team[s.p[1 - ai].act]; if (d && d.hp > 0) { d.st.poison = 3; s.log.push({ t: 'poisoned', w: ai, d: d.de }); } break; }
      case 'M': { const dmg = hit(s, ai, 1.6); if (dmg) { const r = Math.max(1, Math.round(a.max * 0.1)); a.hp = Math.max(0, a.hp - r); s.log.push({ t: 'recoil', w: ai, a: a.de, dmg: r, hp: a.hp, max: a.max }); } break; }
      case 'A': hit(s, ai, 0.9); a.st.jump = 1; break;
      case 'W': { a.st.shell = 2; const h = Math.round(a.max * 0.1); a.hp = Math.min(a.max, a.hp + h); s.log.push({ t: 'shell', w: ai, a: a.de, h, hp: a.hp, max: a.max }); break; }
    }
  } else {
    const q = s.q && s.q[ai], ok = !!act.ok;
    if (q) s.log.push({ t: 'quiz', w: ai, a: a.de, ok, q: q.text, about: q.about, right: q.opts[s.qa[ai]], chosen: act.ans >= 0 ? q.opts[act.ans] : null });
    if (ok) { s.log.push({ t: 'move', w: ai, a: a.de, g: a.g, name: T.move }); hit(s, ai, 1.3); }
    else {
      // Falsch: das gegnerische Tier nutzt die Chance und greift an
      const O = s.p[1 - ai], o = O.team[O.act];
      if (o && o.hp > 0) { s.log.push({ t: 'counter', w: 1 - ai, a: o.de, g: o.g, name: DT[o.g].move }); hit(s, 1 - ai, 0.9, { sure: true }); }
    }
  }
}
function playCard(s, ai, ci) {
  const A = s.p[ai], D = s.p[1 - ai], a = A.team[A.act], d = D.team[D.act], c = A.cards && A.cards[ci];
  if (!c || c.used) { s.log.push({ t: 'move', w: ai, a: a.de, g: a.g, name: DT[a.g].move }); hit(s, ai, 1); return; }
  c.used = 1; const C = CARDS[c.sci]; const ev = { t: 'card', w: ai, a: a.de, card: C.de, sci: c.sci, fx: C.fx };
  const heal = (t, pct) => { const h = Math.max(1, Math.round(t.max * pct)); const old = t.hp; t.hp = Math.min(t.max, t.hp + h); return t.hp - old; };
  switch (C.fx) {
    case 'heal': ev.h = heal(a, C.v); if (C.clean) { delete a.st.poison; delete a.st.trap; ev.clean = 1; } break;
    case 'nectar': ev.h = heal(a, a.g === 'I' ? 0.4 : 0.15); ev.insect = a.g === 'I' ? 1 : 0; break;
    case 'regen': a.st.regen = C.n; a.st.regenV = C.v; break;
    case 'boost': a.st.boost = C.v; break;
    case 'guard': a.st.shell = C.n; if (C.v) ev.h = heal(a, C.v); break;
    case 'fast': a.st.fast = C.n; break;
    case 'slow': if (d) d.st.slow = C.n; break;
    case 'dodge': a.st.jump = 2; if (C.v) ev.h = heal(a, C.v); break;
    case 'ready': A.team.forEach(t => { t.cd = 0; }); break;
    case 'trap': if (d && d.hp > 0 && (d.g === 'I' || Math.random() < 0.6)) { d.st.trap = 1; ev.ok = 1; } break;
    case 'blind': if (d) d.st.blind = 1; break;
    case 'poison': if (d && d.hp > 0) d.st.poison = C.n; break;
    case 'drain': if (d && d.hp > 0) { const x = Math.min(d.hp, Math.round(d.max * C.v)); d.hp -= x; ev.dmg = x; ev.h = heal(a, x / a.max); ev.dhp = d.hp; ev.dmax = d.max; } break;
    case 'break': if (d && d.hp > 0) { delete d.st.shell; delete d.st.jump; const x = Math.round(d.max * C.v); d.hp = Math.max(0, d.hp - x); ev.dmg = x; ev.dhp = d.hp; ev.dmax = d.max; } break;
    case 'team': ev.h = 0; A.team.forEach(t => { if (t.hp > 0) ev.h += heal(t, C.v); }); break;
  }
  ev.hp = a.hp; ev.max = a.max; ev.d = d ? d.de : '';
  s.log.push(ev);
}
function autoSwap(s, k) {
  const P = s.p[k];
  if (P.team[P.act].hp > 0) return;
  s.log.push({ t: 'faint', w: k, a: P.team[P.act].de });
  const n = P.team.findIndex(t => t.hp > 0);
  if (n >= 0) { P.act = n; s.log.push({ t: 'swap', w: k, a: P.team[n].de, auto: 1 }); }
}
function resolveTurn(s) {
  const acts = s.acts;
  s.log.push({ t: 'turn', n: s.turn });
  // Wechsel zuerst
  for (const k of [0, 1]) {
    const a = acts[k];
    if (a.t === 'swap') { const P = s.p[k], i = a.i; if (P.team[i] && P.team[i].hp > 0 && i !== P.act) { P.act = i; s.log.push({ t: 'swap', w: k, a: P.team[i].de }); } }
  }
  const sp = k => { const t = s.p[k].team[s.p[k].act]; return t.spd + (t.st.fast ? 10 : 0) - (t.st.slow ? 10 : 0) + Math.random() * 0.5; };
  const order = sp(0) >= sp(1) ? [0, 1] : [1, 0];
  for (const k of order) {
    if (acts[k].t !== 'swap') doAction(s, k, acts[k]);
    for (const j of [0, 1]) autoSwap(s, j);
    if (!alive(s.p[0]) || !alive(s.p[1])) break;
  }
  // Rundenende: Gift, Photosynthese, Abklingzeiten
  for (const k of [0, 1]) {
    const P = s.p[k];
    for (const t of P.team) { if (t.cd > 0) t.cd--; }
    const a = P.team[P.act];
    if (a && a.hp > 0) {
      if (a.st.poison) { const d = Math.max(1, Math.round(a.max * 0.08)); a.hp = Math.max(0, a.hp - d); a.st.poison--; if (!a.st.poison) delete a.st.poison; s.log.push({ t: 'poison', w: k, a: a.de, dmg: d, hp: a.hp, max: a.max }); }
      if (a.g === 'P' && a.hp > 0 && a.hp < a.max) { const h = Math.max(1, Math.round(a.max * 0.05)); a.hp = Math.min(a.max, a.hp + h); s.log.push({ t: 'sun', w: k, a: a.de, h, hp: a.hp, max: a.max }); }
      if (a.st.regen && a.hp > 0) { const h = Math.max(1, Math.round(a.max * a.st.regenV)); const o = a.hp; a.hp = Math.min(a.max, a.hp + h); if (a.hp > o) s.log.push({ t: 'regen', w: k, a: a.de, h: a.hp - o, hp: a.hp, max: a.max }); a.st.regen--; if (!a.st.regen) { delete a.st.regen; delete a.st.regenV; } }
      if (a.st.shell) { a.st.shell--; if (!a.st.shell) delete a.st.shell; }
      for (const x of ['fast', 'slow']) if (a.st[x]) { a.st[x]--; if (!a.st[x]) delete a.st[x]; }
    }
    autoSwap(s, k);
  }
  s.acts = [null, null]; s.turn++; s.ev = (s.ev || 0) + 1;
  if (alive(s.p[0]) && alive(s.p[1])) { genQ(s, 0); genQ(s, 1); }
  const a0 = alive(s.p[0]), a1 = alive(s.p[1]);
  if (!a0 || !a1) finish(s, a0 ? 0 : a1 ? 1 : -1, 'besiegt');
  else if (s.turn > 40) { const hp = k => s.p[k].team.reduce((x, t) => x + t.hp / t.max, 0); finish(s, hp(0) > hp(1) ? 0 : hp(1) > hp(0) ? 1 : -1, 'Zeitlimit'); }
}
// ===== Duell 2 (ab App 6.16): keine Fragen, echte Attacken je Art, Starter, nur eigene Funde =====
const MV = {"Turdus merula":[["Schnabelhieb",{"p":1,"fx":"peck"}],["Gesangs-Duell",{"p":0.7,"slow":2,"fast":2,"fx":"sound"}]],"Parus major":[["Meisenpick",{"p":1,"fx":"peck"}],["Raupenjagd",{"p":1.3,"vs":{"I":1.6},"fx":"peck"}]],"Cyanistes caeruleus":[["Kopf\u00fcber-Pick",{"p":1,"fx":"peck"}],["Turnkunst",{"p":0.8,"jump":1,"fx":"speed"}]],"Erithacus rubecula":[["Revierhieb",{"p":1,"fx":"peck"}],["Revier-Gesang",{"p":0.5,"slow":2,"fast":2,"fx":"sound"}]],"Passer domesticus":[["Spatzenpick",{"p":1,"fx":"peck"}],["Spatzenbande",{"k":3,"p":0.45,"fx":"swarm"}]],"Columba palumbus":[["Fl\u00fcgelklatscher",{"p":1,"fx":"wind"}],["Klatschflug",{"p":0.7,"jump":1,"fx":"wind"}]],"Corvus corone":[["Kr\u00e4henhieb",{"p":1,"fx":"peck"}],["Nussknacker-Wurf",{"p":1.9,"miss":0.25,"fx":"seed"}]],"Pica pica":[["Elsterhieb",{"p":1,"fx":"peck"}],["Glitzerklau",{"p":0.9,"drain":0.6,"fx":"drain"}]],"Fringilla coelebs":[["Finkenschlag",{"p":1,"fx":"peck"}],["Pink-pink-Ruf",{"shell":1,"fast":2,"fx":"sound"}]],"Troglodytes troglodytes":[["Winzlingshieb",{"p":1,"fx":"peck"}],["Lauter Schmetterer",{"p":0.5,"blind":1,"fx":"sound"}]],"Psittacula krameri":[["Krummschnabel",{"p":1,"fx":"bite"}],["Kreischflug",{"p":1.2,"slow":2,"fx":"sound"}]],"Dendrocopos major":[["Spechthieb",{"p":1,"fx":"peck"}],["Trommelwirbel",{"k":4,"p":0.38,"fx":"peck"}]],"Picus viridis":[["Schnabelhieb",{"p":1,"fx":"peck"}],["Klebezunge",{"p":1.4,"sure":1,"vs":{"I":1.5},"fx":"tongue"}]],"Buteo buteo":[["Krallengriff",{"p":1,"fx":"claw"}],["Kreisender Sturzflug",{"p":1.9,"miss":0.2,"vs":{"M":1.5},"fx":"dive"}]],"Ardea cinerea":[["Speerschnabel",{"p":1.1,"fx":"peck"}],["Lauerstellung",{"boost":2.2,"shell":1,"fx":"power"}]],"Apus apus":[["Luftschnapp",{"p":1,"vs":{"I":1.3},"fx":"wind"}],["Turboflug",{"p":1.1,"fast":3,"fx":"speed"}]],"Falco tinnunculus":[["Krallengriff",{"p":1,"fx":"claw"}],["R\u00fcttelflug-Sturz",{"p":1.8,"sure":1,"fx":"dive"}]],"Strix aluco":[["Lautloser Griff",{"p":1,"sure":1,"fx":"claw"}],["Nachtjagd",{"p":1.3,"blind":1,"fx":"dive"}]],"Alcedo atthis":[["Fischsto\u00df",{"p":1,"fx":"water"}],["Blauer Pfeil",{"p":1.6,"sure":1,"fast":2,"fx":"dive"}]],"Dryocopus martius":[["Mei\u00dfelschnabel",{"p":1.1,"fx":"peck"}],["Baumh\u00f6hle",{"shell":2,"heal":0.15,"fx":"shield"}]],"Falco peregrinus":[["Krallenschlag",{"p":1,"fx":"claw"}],["Rekord-Sturzflug",{"p":2.2,"miss":0.2,"fx":"dive"}]],"Ardea alba":[["Speerschnabel",{"p":1.1,"fx":"peck"}],["Federpracht",{"p":0.6,"blind":1,"fx":"wind"}]],"Alopochen aegyptiaca":[["Fl\u00fcgelbug-Schlag",{"p":1,"fx":"wind"}],["Revierwut",{"p":1.5,"recoil":0.08,"fx":"power"}]],"Cygnus atratus":[["Fl\u00fcgelschlag",{"p":1,"fx":"wind"}],["Schwanenwut",{"p":1.7,"recoil":0.1,"fx":"wind"}]],"Prunella modularis":[["Pick",{"p":1,"fx":"peck"}],["Heckenversteck",{"jump":2,"heal":0.15,"fx":"speed"}]],"Coccinella septempunctata":[["L\u00e4usejagd",{"p":1,"vs":{"I":1.3},"fx":"bite"}],["Bitteres Blut",{"p":0.5,"poison":3,"fx":"poison"}]],"Harmonia axyridis":[["L\u00e4usefresser",{"p":1,"fx":"bite"}],["Schwarm-Invasion",{"k":3,"p":0.45,"fx":"swarm"}]],"Apis mellifera":[["Stachelstich",{"p":1,"poison":1,"fx":"sting"}],["Schw\u00e4nzeltanz",{"heal":0.3,"fx":"heal"}]],"Bombus terrestris":[["Brummsto\u00df",{"p":1,"fx":"wind"}],["Pollenladung",{"boost":1.6,"heal":0.1,"fx":"power"}]],"Vespa crabro":[["Kieferzange",{"p":1,"vs":{"I":1.3},"fx":"bite"}],["Hornissenstich",{"p":1.6,"poison":2,"miss":0.15,"fx":"sting"}]],"Pyrrhocoris apterus":[["Saugr\u00fcssel",{"p":0.9,"drain":0.4,"fx":"drain"}],["Feuerwanzen-Schar",{"k":3,"p":0.4,"fx":"swarm"}]],"Episyrphus balteatus":[["Schwirrsto\u00df",{"p":1,"fx":"wind"}],["Wespen-Verkleidung",{"blind":1,"jump":1,"fx":"cloud"}]],"Aglais io":[["Fl\u00fcgelschlag",{"p":1,"fx":"wind"}],["Augenflecken-Schreck",{"p":0.6,"blind":1,"fx":"cloud"}]],"Aglais urticae":[["Fl\u00fcgelschlag",{"p":1,"fx":"wind"}],["Sonne tanken",{"heal":0.25,"fast":2,"fx":"heal"}]],"Gonepteryx rhamni":[["Flattersto\u00df",{"p":1,"fx":"wind"}],["Frostschutz",{"shell":2,"regen":[3,0.06],"fx":"shield"}]],"Chrysoperla carnea":[["Blattlausl\u00f6we",{"p":1,"vs":{"I":1.4},"fx":"bite"}],["Stinkdr\u00fcse",{"p":0.4,"blind":1,"fx":"cloud"}]],"Aeshna cyanea":[["Fangkorb",{"p":1.1,"vs":{"I":1.4},"fx":"bite"}],["Jagdflug",{"k":2,"p":0.8,"sure":1,"fx":"speed"}]],"Macroglossum stellatarum":[["Schwirrflug",{"p":1,"fx":"wind"}],["Kolibri-Turbo",{"fast":3,"jump":1,"fx":"speed"}]],"Lucanus cervus":[["Geweihzange",{"p":1.2,"fx":"bite"}],["Kraftwurf",{"p":2,"miss":0.25,"fx":"power"}]],"Typhaeus typhoeus":[["Hornsto\u00df",{"p":1.1,"fx":"bite"}],["Mistkugel-Rammsto\u00df",{"p":1.6,"fx":"seed"}]],"Erannis defoliaria":[["Flattersto\u00df",{"p":1,"fx":"wind"}],["Raupenfra\u00df",{"p":1.2,"vs":{"P":1.5},"fx":"leaf"}]],"Operophtera brumata":[["Raupenbiss",{"p":1,"vs":{"P":1.3},"fx":"bite"}],["Raupenheer",{"k":3,"p":0.4,"fx":"swarm"}]],"Phlogophora meticulosa":[["Flattersto\u00df",{"p":1,"fx":"wind"}],["Welkes-Blatt-Tarnung",{"jump":2,"fx":"speed"}]],"Corythucha ciliata":[["Saugstich",{"p":0.9,"drain":0.4,"fx":"drain"}],["Massenbefall",{"k":3,"p":0.35,"fx":"swarm"}]],"Zoropsis spinimana":[["Klauenbiss",{"p":1,"fx":"bite"}],["Sprungangriff",{"p":1.6,"sure":1,"fx":"claw"}]],"Araneus diadematus":[["Giftbiss",{"p":1,"poison":1,"fx":"sting"}],["Radnetz",{"p":0.5,"trap":0.8,"fx":"web"}]],"Porcellio scaber":[["Panzersto\u00df",{"p":1,"fx":"power"}],["Feuchtversteck",{"shell":2,"heal":0.1,"fx":"shield"}]],"Argiope bruennichi":[["Giftbiss",{"p":1,"poison":1,"fx":"sting"}],["Zickzack-Netz",{"p":0.4,"trap":0.9,"fx":"web"}]],"Pholcus phalangioides":[["Langbeinhieb",{"p":1,"fx":"claw"}],["Zitter-Wirbel",{"jump":2,"fx":"speed"}]],"Larinioides sclopetarius":[["Giftbiss",{"p":1,"poison":1,"fx":"sting"}],["Laternen-Netz",{"p":0.6,"trap":0.7,"fx":"web"}]],"Philoscia muscorum":[["Panzersto\u00df",{"p":1,"fx":"power"}],["Flinker R\u00fcckzug",{"jump":1,"fast":2,"fx":"speed"}]],"Bellis perennis":[["Bl\u00fctenwirbel",{"p":0.9,"fx":"leaf"}],["Sonnenblick",{"regen":[3,0.08],"shell":1,"fx":"heal"}]],"Taraxacum officinale":[["Pusteblume",{"p":1,"fx":"seed"}],["Schirmchenflug",{"k":3,"p":0.42,"fx":"seed"}]],"Urtica dioica":[["Brennhaar-Stich",{"p":1,"poison":1,"vs":{"M":1.3},"fx":"sting"}],["Nesselpeitsche",{"p":0.7,"poison":3,"fx":"vine"}]],"Plantago lanceolata":[["Blattpeitsche",{"p":1,"fx":"vine"}],["Heilsaft",{"heal":0.3,"clean":1,"fx":"heal"}]],"Quercus robur":[["Eichelhagel",{"p":1.1,"fx":"seed"}],["Eichenschild",{"shell":2,"heal":0.1,"fx":"shield"}]],"Fagus sylvatica":[["Astschlag",{"p":1,"fx":"vine"}],["Bucheckernhagel",{"k":3,"p":0.45,"fx":"seed"}]],"Acer pseudoplatanus":[["Rasierblatt",{"p":1,"vs":{"A":1.3},"fx":"leaf"}],["Propellersamen",{"k":2,"p":0.6,"sure":1,"fx":"seed"}]],"Hedera helix":[["Rankenhieb",{"p":0.9,"slow":1,"fx":"vine"}],["Umklammern",{"p":0.5,"trap":0.8,"fx":"vine"}]],"Ficaria verna":[["Rasierblatt",{"p":1,"fx":"leaf"}],["Fr\u00fchlingsspross",{"regen":[3,0.1],"fx":"heal"}]],"Anemone nemorosa":[["Bl\u00fctensto\u00df",{"p":1,"fx":"leaf"}],["Giftpuder",{"p":0.4,"poison":3,"fx":"poison"}]],"Cardamine pratensis":[["Bl\u00fctensto\u00df",{"p":1,"fx":"leaf"}],["Schaumversteck",{"jump":2,"heal":0.1,"fx":"speed"}]],"Allium ursinum":[["Knoblauchduft",{"p":1,"vs":{"I":1.3},"fx":"cloud"}],["Duftwolke",{"p":0.5,"blind":1,"fx":"cloud"}]],"Arum maculatum":[["Rasierblatt",{"p":1,"fx":"leaf"}],["Fliegenfalle",{"p":0.5,"trap":1,"vs":{"I":1.5},"fx":"web"}]],"Ophrys apifera":[["Bl\u00fctensto\u00df",{"p":1,"fx":"leaf"}],["Bienen-T\u00e4uschung",{"blind":1,"jump":1,"fx":"cloud"}]],"Viscum album":[["Klebbeere",{"p":1,"fx":"seed"}],["Saugsamen",{"p":0.4,"leech":4,"fx":"drain"}]],"Trametes versicolor":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Z\u00e4he Rinde",{"shell":2,"fx":"shield"}]],"Amanita muscaria":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Giftpilz",{"p":0.3,"poison":4,"fx":"poison"}]],"Coprinus comatus":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Tintenspritzer",{"p":0.6,"blind":1,"fx":"cloud"}]],"Auricularia auricula-judae":[["Glibberhieb",{"p":1,"fx":"slime"}],["Wackelohr",{"jump":1,"heal":0.15,"fx":"speed"}]],"Fuligo septica":[["Schleimfaden",{"p":0.7,"slow":2,"fx":"slime"}],["Wandernder Schleim",{"p":0.5,"trap":0.7,"fx":"slime"}]],"Flammulina velutipes":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Frostfest",{"shell":2,"regen":[2,0.08],"fx":"shield"}]],"Coprinellus micaceus":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Glitzerstaub",{"p":0.5,"blind":1,"fx":"cloud"}]],"Ganoderma adspersum":[["Holzf\u00e4ule-Sto\u00df",{"p":1.1,"vs":{"P":1.3},"fx":"spore"}],["Sporenwolke",{"p":0.4,"poison":3,"fx":"poison"}]],"Stereum hirsutum":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Haarige Kruste",{"shell":2,"fx":"shield"}]],"Xanthoria parietina":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Doppelleben",{"heal":0.3,"fx":"heal"}]],"Sciurus vulgaris":[["Nagezahn",{"p":1,"fx":"bite"}],["Nussvorrat",{"heal":0.35,"fx":"heal"}]],"Oryctolagus cuniculus":[["Hinterlauf-Tritt",{"p":1,"fx":"claw"}],["Hakenschlag",{"jump":1,"fast":2,"fx":"speed"}]],"Erinaceus europaeus":[["Stachelsto\u00df",{"p":1,"fx":"thorn"}],["Stachelkugel",{"p":0.4,"shell":2,"fx":"shield"}]],"Talpa europaea":[["Grabkralle",{"p":1,"vs":{"W":1.4},"fx":"claw"}],["Abtauchen",{"jump":2,"fx":"speed"}]],"Vulpes vulpes":[["Fuchsbiss",{"p":1.2,"fx":"bite"}],["M\u00e4usesprung",{"p":1.8,"miss":0.2,"fx":"dive"}]],"Pipistrellus pipistrellus":[["Insektenschnapp",{"p":1,"vs":{"I":1.5},"fx":"bite"}],["Ultraschall",{"p":1.4,"sure":1,"fx":"sound"}]],"Myocastor coypus":[["Nagezahn",{"p":1,"fx":"bite"}],["Abtauchen",{"jump":1,"heal":0.15,"fx":"water"}]],"Bufo bufo":[["Zungenschuss",{"p":1,"vs":{"I":1.3},"fx":"tongue"}],["Kr\u00f6tengift",{"p":0.4,"poison":3,"fx":"poison"}]],"Rana temporaria":[["Zungenschuss",{"p":1,"vs":{"I":1.3},"fx":"tongue"}],["Froschsprung",{"p":0.9,"jump":1,"fx":"water"}]],"Ichthyosaura alpestris":[["Schnappbiss",{"p":1,"fx":"bite"}],["Wasserwirbel",{"p":0.8,"heal":0.1,"fx":"water"}]],"Lacerta agilis":[["Schnappbiss",{"p":1,"fx":"bite"}],["Schwanz abwerfen",{"jump":2,"heal":0.1,"fx":"speed"}]],"Lissotriton vulgaris":[["Schnappbiss",{"p":1,"fx":"bite"}],["Wasserwirbel",{"p":0.8,"heal":0.1,"fx":"water"}]],"Cepaea nemoralis":[["Raspelzunge",{"p":1,"vs":{"P":1.3},"fx":"bite"}],["Schneckenhaus",{"shell":2,"heal":0.1,"fx":"shield"}]],"Helix pomatia":[["Raspelzunge",{"p":1,"vs":{"P":1.3},"fx":"bite"}],["Kalkdeckel",{"shell":3,"fx":"shield"}]],"Cornu aspersum":[["Raspelzunge",{"p":1,"vs":{"P":1.3},"fx":"bite"}],["Schleimspur",{"p":0.5,"slow":2,"fx":"slime"}]]};const MVG = {"B":[["Schnabelhieb",{"p":1,"fx":"peck"}],["Sturzflug",{"p":1.8,"miss":0.25,"fx":"dive"}]],"I":[["Kieferbiss",{"p":1,"fx":"bite"}],["Schwarmangriff",{"k":3,"p":0.45,"fx":"swarm"}]],"S":[["Giftbiss",{"p":1,"poison":1,"fx":"sting"}],["Netzfalle",{"p":0.6,"trap":0.6,"fx":"web"}]],"P":[["Rasierblatt",{"p":1,"fx":"leaf"}],["Solarstrahl",{"p":2,"cd":4,"fx":"sun"}]],"F":[["Sporensto\u00df",{"p":1,"fx":"spore"}],["Giftsporen",{"p":0.4,"poison":3,"fx":"poison"}]],"M":[["Krallenhieb",{"p":1,"fx":"claw"}],["Kraftakt",{"p":1.6,"recoil":0.1,"fx":"power"}]],"A":[["Zungenschuss",{"p":1,"fx":"tongue"}],["Froschsprung",{"p":0.9,"jump":1,"fx":"water"}]],"W":[["Raspelzunge",{"p":1,"fx":"bite"}],["Schneckenhaus",{"shell":2,"heal":0.1,"fx":"shield"}]]};const STARTERS = {"hornisse":{"sci":"Vespa crabro","g":"I","n":["Hornissen-Ei","Hornissen-Larve","Hornissen-Puppe","Hornisse"],"pa":["panzer","bande","panzer","jagd"],"m":[[["Kullern",{"p":0.8,"fx":"power"}],["Wabenschutz",{"shell":2,"heal":0.1,"fx":"shield"}]],[["Hungriger Biss",{"p":1,"fx":"bite"}],["Arbeiterinnen-F\u00fctterung",{"heal":0.3,"fx":"heal"}]],[["Zucken",{"p":0.9,"fx":"power"}],["Verwandlung",{"heal":0.25,"boost":1.8,"fx":"heal"}]],[["Kieferzange",{"p":1.1,"vs":{"I":1.3},"fx":"bite"}],["Hornissenstich",{"p":1.6,"poison":2,"miss":0.15,"fx":"sting"}]]]},"tagpfauenauge":{"sci":"Aglais io","g":"I","n":["Tagpfauenauge-Eier","Tagpfauenauge-Raupe","Tagpfauenauge-Puppe","Tagpfauenauge"],"pa":["panzer","brenn","panzer","tarn"],"m":[[["Kullern",{"p":0.8,"fx":"power"}],["Brennnessel-Schutz",{"shell":2,"heal":0.1,"fx":"shield"}]],[["Blattfresser",{"p":1,"heal":0.08,"vs":{"P":1.3},"fx":"leaf"}],["Dornenkleid",{"p":0.7,"shell":1,"fx":"thorn"}]],[["Zucken",{"p":0.9,"fx":"power"}],["Verwandlung",{"heal":0.25,"boost":1.8,"fx":"heal"}]],[["Fl\u00fcgelschlag",{"p":1.1,"fx":"wind"}],["Augenflecken-Schreck",{"p":0.8,"blind":1,"fx":"cloud"}]]]},"grasfrosch":{"sci":"Rana temporaria","g":"A","n":["Froschlaich","Kaulquappe","Jungfrosch","Grasfrosch"],"pa":["nachw","feucht","feucht","haut"],"m":[[["Glibbersto\u00df",{"p":0.8,"fx":"slime"}],["Tausend Eier",{"regen":[3,0.09],"fx":"heal"}]],[["Raspelmund",{"p":1,"fx":"bite"}],["Schwarmwirbel",{"k":3,"p":0.42,"fx":"swarm"}]],[["H\u00fcpfer",{"p":1,"fx":"water"}],["Abtauchen",{"jump":1,"heal":0.12,"fx":"water"}]],[["Zungenschuss",{"p":1.1,"vs":{"I":1.3},"fx":"tongue"}],["Weiter Sprung",{"p":1.2,"jump":1,"fx":"water"}]]]},"amsel":{"sci":"Turdus merula","g":"B","n":["Amsel-Ei","Amsel-Nestling","Amsel-\u00c4stling","Amsel"],"pa":["assel","bande","tarn","flink"],"m":[[["Wackeln",{"p":0.8,"fx":"power"}],["Nestw\u00e4rme",{"regen":[3,0.09],"fx":"heal"}]],[["Sperrschnabel",{"p":1,"fx":"peck"}],["Bettelruf",{"heal":0.3,"fx":"sound"}]],[["Picken",{"p":1,"fx":"peck"}],["Ducken und Tarnen",{"jump":1,"heal":0.12,"fx":"speed"}]],[["Schnabelhieb",{"p":1.1,"fx":"peck"}],["Alarmruf",{"p":0.6,"slow":2,"fast":2,"fx":"sound"}]]]}};const PAS = {"Turdus merula":"flink","Parus major":"schlau","Cyanistes caeruleus":"flink","Erithacus rubecula":"jagd","Passer domesticus":"bande","Columba palumbus":"flink","Corvus corone":"schlau","Pica pica":"schlau","Fringilla coelebs":"flink","Troglodytes troglodytes":"tarn","Psittacula krameri":"bande","Dendrocopos major":"auge","Picus viridis":"auge","Buteo buteo":"auge","Ardea cinerea":"lauer","Apus apus":"flink","Falco tinnunculus":"auge","Strix aluco":"lautlos","Alcedo atthis":"jagd","Dryocopus martius":"auge","Falco peregrinus":"jagd","Ardea alba":"lauer","Alopochen aegyptiaca":"bande","Cygnus atratus":"fell","Prunella modularis":"tarn","Coccinella septempunctata":"warn","Harmonia axyridis":"schwarm","Apis mellifera":"stachel","Bombus terrestris":"pelz","Vespa crabro":"jagd","Pyrrhocoris apterus":"warn","Episyrphus balteatus":"schwirr","Aglais io":"tarn","Aglais urticae":"schwirr","Gonepteryx rhamni":"kalt","Chrysoperla carnea":"jagd","Aeshna cyanea":"auge","Macroglossum stellatarum":"schwirr","Lucanus cervus":"panzer","Typhaeus typhoeus":"panzer","Erannis defoliaria":"kalt","Operophtera brumata":"kalt","Phlogophora meticulosa":"tarn","Corythucha ciliata":"schwarm","Zoropsis spinimana":"lauer","Araneus diadematus":"seide","Porcellio scaber":"assel","Argiope bruennichi":"seide","Pholcus phalangioides":"klett","Larinioides sclopetarius":"seide","Philoscia muscorum":"assel","Bellis perennis":"photo","Taraxacum officinale":"wurzel","Urtica dioica":"brenn","Plantago lanceolata":"wurzel","Quercus robur":"rinde","Fagus sylvatica":"rinde","Acer pseudoplatanus":"rinde","Hedera helix":"klett","Ficaria verna":"photo","Anemone nemorosa":"giftsaft","Cardamine pratensis":"duft","Allium ursinum":"duft","Arum maculatum":"giftsaft","Ophrys apifera":"duft","Viscum album":"wurzel","Trametes versicolor":"zaeh","Amanita muscaria":"giftpilz","Coprinus comatus":"sporen","Auricularia auricula-judae":"zersetz","Fuligo septica":"schleim","Flammulina velutipes":"kalt","Coprinellus micaceus":"sporen","Ganoderma adspersum":"zersetz","Stereum hirsutum":"zaeh","Xanthoria parietina":"zersetz","Sciurus vulgaris":"klett","Oryctolagus cuniculus":"flink","Erinaceus europaeus":"igel","Talpa europaea":"nase","Vulpes vulpes":"nase","Pipistrellus pipistrellus":"echo","Myocastor coypus":"nager","Bufo bufo":"haut","Rana temporaria":"feucht","Ichthyosaura alpestris":"nachw","Lacerta agilis":"sonne","Lissotriton vulgaris":"nachw","Cepaea nemoralis":"haus","Helix pomatia":"haus","Cornu aspersum":"schleim"};const PASG = {"B":"flink","I":"panzer","S":"lauer","P":"photo","F":"sporen","M":"fell","A":"feucht","W":"schleim"};const PDEF = {"photo":{"n":"Photosynthese","d":"heilt jede Runde 5 % LP","regenR":0.05},"dornen":{"n":"Dornen","d":"wer zuschl\u00e4gt, verliert selbst 6 % LP","thorns":0.06},"brenn":{"n":"Brennhaare","d":"wer zuschl\u00e4gt, wird oft vergiftet","cPoison":0.35},"giftsaft":{"n":"Giftsaft","d":"wer zuschl\u00e4gt, wird manchmal vergiftet","cPoison":0.25},"wurzel":{"n":"Tiefe Wurzeln","d":"kann nicht festgehalten werden, heilt 3 % je Runde","antiTrap":1,"regenR":0.03},"rinde":{"n":"Dicke Rinde","d":"nimmt 18 % weniger Schaden","tough":0.82},"bitter":{"n":"Bitterstoffe","d":"Insekten und Schnecken machen 35 % weniger Schaden","resist":{"I":0.65,"W":0.65}},"duft":{"n":"Duftwolke","d":"Angreifer wird manchmal verwirrt","cBlind":0.25},"klett":{"n":"Kletterk\u00fcnstler","d":"weicht 15 % der Angriffe aus","dodge":0.15},"flink":{"n":"Flinke Fl\u00fcgel","d":"schneller und weicht 10 % aus","dodge":0.1,"spd":2},"auge":{"n":"Adlerauge","d":"landet \u00f6fter Volltreffer","crit":0.22},"jagd":{"n":"Jagdinstinkt","d":"erster Angriff im Kampf +40 %","first":1.4},"lautlos":{"n":"Lautloser Flug","d":"erster Angriff +30 % und trifft sicher","first":1.3,"firstSure":1},"bande":{"n":"Gemeinsam stark","d":"macht 12 % mehr Schaden","dmgUp":1.12},"schlau":{"n":"Schlaukopf","d":"Spezial-Attacke ist 1 Runde fr\u00fcher bereit","cdDown":1},"panzer":{"n":"Chitinpanzer","d":"nimmt 15 % weniger Schaden","tough":0.85},"warn":{"n":"Warnfarbe","d":"V\u00f6gel und S\u00e4uger machen 30 % weniger Schaden","resist":{"B":0.7,"M":0.7}},"stachel":{"n":"Giftstachel","d":"wer zuschl\u00e4gt, wird manchmal vergiftet","cPoison":0.25},"schwirr":{"n":"Schwirrflug","d":"weicht 15 % der Angriffe aus","dodge":0.15},"pelz":{"n":"Pelzheizung","d":"schneller und nimmt 10 % weniger Schaden","spd":2,"tough":0.9},"tarn":{"n":"Tarnung","d":"der erste gegnerische Angriff geht daneben","firstDodge":1},"lauer":{"n":"Lauerj\u00e4ger","d":"erster Angriff im Kampf +50 %","first":1.5},"seide":{"n":"Spinnenseide","d":"Festhalten klappt viel \u00f6fter","trapUp":0.25},"assel":{"n":"Asselpanzer","d":"nimmt 20 % weniger Schaden","tough":0.8},"fell":{"n":"Dickes Fell","d":"nimmt 12 % weniger Schaden","tough":0.88},"igel":{"n":"Stachelkleid","d":"wer zuschl\u00e4gt, verliert selbst 8 % LP","thorns":0.08},"nase":{"n":"Sp\u00fcrnase","d":"Angriffe treffen immer","sureAll":1},"nager":{"n":"Nagez\u00e4hne","d":"macht 15 % mehr Schaden","dmgUp":1.15},"echo":{"n":"Echoortung","d":"l\u00e4sst sich nicht verwirren, mehr Volltreffer","antiBlind":1,"crit":0.15},"haut":{"n":"Giftige Haut","d":"wer zuschl\u00e4gt, wird oft vergiftet","cPoison":0.3},"feucht":{"n":"Feuchte Haut","d":"heilt jede Runde 4 % LP","regenR":0.04},"nachw":{"n":"Nachwachsen","d":"heilt jede Runde 6 % LP","regenR":0.06},"sonne":{"n":"Sonnenbad","d":"schneller, erster Angriff +20 %","spd":2,"first":1.2},"schleim":{"n":"Schleimspur","d":"wer zuschl\u00e4gt, wird oft langsamer","cSlow":0.4},"haus":{"n":"Schneckenhaus","d":"unter halben LP nur halber Schaden","lowShell":0.5},"sporen":{"n":"Sporenwolke","d":"wer zuschl\u00e4gt, wird manchmal verwirrt","cBlind":0.25},"giftpilz":{"n":"Giftig","d":"wer zuschl\u00e4gt, wird oft vergiftet","cPoison":0.3},"zaeh":{"n":"Z\u00e4h","d":"nimmt 15 % weniger Schaden","tough":0.85},"zersetz":{"n":"Zersetzer","d":"heilt jede Runde 4 % LP","regenR":0.04},"schwarm":{"n":"Schwarm","d":"mehrfache Treffer sind st\u00e4rker","multiUp":1.25},"kalt":{"n":"Frostfest","d":"kann nicht vergiftet werden","antiPoison":1}};const EFF = {"B":{"I":2,"S":2,"W":2,"A":1.5,"M":1.25},"A":{"I":2,"S":1.5,"W":1.5},"M":{"I":1.5,"W":1.5,"B":1.25,"F":1.25},"S":{"I":2},"I":{"P":2,"F":1.25},"W":{"P":2,"F":2},"F":{"P":1.5,"M":1.25},"P":{"A":1.5,"M":1.5,"B":1.5,"S":1.25}};
const TURN_MOVE = 25000;
const GROUPS2 = 'BISMAWPF';
const PA_ = t => (t && PDEF[t.pa]) || {};
const paInfo = k => PDEF[k] ? { k, n: PDEF[k].n, d: PDEF[k].d } : null;
const moveSet = (sci, g) => (MV[sci] || MVG[g] || MVG.I).map((m, i) => ({ n: m[0], ...m[1], cd: i ? (m[1].cd || 3) : 0 }));
function mDesc(m) {
  const o = [];
  if (m.p) o.push((m.k > 1 ? m.k + '\u00d7 ' : '') + (m.p * (m.k || 1) >= 1.6 ? 'starker Treffer' : m.p * (m.k || 1) < 0.75 ? 'leichter Treffer' : 'Treffer'));
  if (m.vs) o.push('extra stark gegen ' + Object.keys(m.vs).map(g => ({ B: 'V\u00f6gel', I: 'Insekten', M: 'S\u00e4uger', S: 'Spinnen', P: 'Pflanzen', A: 'Amphibien', W: 'Schnecken', F: 'Pilze' })[g]).join(', '));
  if (m.sure) o.push('trifft sicher'); if (m.miss) o.push('kann danebengehen');
  if (m.poison) o.push('vergiftet'); if (m.trap) o.push('h\u00e4lt fest'); if (m.blind) o.push('Gegner verfehlt'); if (m.slow) o.push('bremst Gegner');
  if (m.drain) o.push('saugt Kraft ab'); if (m.leech) o.push('Saugsamen: zieht jede Runde Kraft ab'); if (m.heal) o.push('heilt ' + Math.round(m.heal * 100) + ' %'); if (m.regen) o.push('heilt jede Runde');
  if (m.shell) o.push('Schutz'); if (m.jump) o.push('weicht aus'); if (m.fast) o.push('wird schneller'); if (m.boost) o.push('n\u00e4chster Angriff st\u00e4rker');
  if (m.recoil) o.push('kostet eigene LP'); if (m.clean) o.push('entfernt Gift');
  return o.join(' \u00b7 ');
}
const starterLv = xp => Math.min(40, 1 + Math.floor(Math.sqrt(Math.max(0, +xp || 0) / 5)));
const starterStage = lv => lv >= 20 ? 4 : lv >= 10 ? 3 : lv >= 5 ? 2 : 1;
const CROWNG = { P: 'PF', I: 'ISW', B: 'B', MA: 'MA' };
function mkMon(sci, de, g, r, n, lv, xp0, crown, k) {
  const v = hashVar(sci), T = DT[g], bonus = n ? Math.min(0.2, 0.1 + 0.02 * (n - 1)) : 0, lm = (1 + 0.06 * (lv - 1)) * (crown ? 1.1 : 1) * (k || 1);
  const max = Math.round((T.hp * v * (1 + bonus) + 12) * lm), atk = Math.round((T.atk * (2 - v) * (1 + bonus) + 3) * lm);
  return { sci, de, g, r, n, bonus: Math.round(bonus * 100), lv, xp0, hp: max, max, atk, spd: T.spd + Math.round((v - 1) * 20) + Math.floor((lv - 1) / 3) + ((PDEF[PAS[sci] || PASG[g]] || {}).spd || 0), cd: 0, st: {}, mv: moveSet(sci, g), pa: PAS[sci] || PASG[g] };
}
function mkStarter(id, xp, crown) {
  const S0 = STARTERS[id]; if (!S0) return null;
  const lv = starterLv(xp), st = starterStage(lv), T = DT[S0.g], k = [0.85, 1, 1.12, 1.25][st - 1] * (1 + 0.01 * (lv - 1)) * (crown ? 1.1 : 1);
  const max = Math.round((T.hp + 12) * k), atk = Math.round((T.atk + 3) * k);
  return { sci: S0.sci, de: S0.n[st - 1], g: S0.g, r: 1, n: 0, bonus: 0, lv, xp0: 0, hp: max, max, atk, spd: T.spd + st + ((PDEF[(S0.pa || [])[st - 1]] || {}).spd || 0), cd: 0, st: {}, starter: id, stg: st, pa: (S0.pa || [])[st - 1] || PASG[S0.g],
    mv: S0.m[st - 1].map((m, i) => ({ n: m[0], ...m[1], cd: i ? (m[1].cd || 3) : 0 })) };
}
function effMult2(a, d) { const x = (EFF[a] && EFF[a][d]) || 1, y = (EFF[d] && EFF[d][a]) || 1; return x * (y >= 2 ? 0.5 : y >= 1.5 ? 0.75 : 1); }
function hit2(s, ai, power, opt = {}) {
  const A = s.p[ai], D = s.p[1 - ai], a = A.team[A.act], d = D.team[D.act];
  if (!a || !d || a.hp <= 0 || d.hp <= 0) return 0;
  const PA = PA_(a), PD = PA_(d), firstA = PA.first && !a.fa, sure = opt.sure || PA.sureAll || (PA.firstSure && !a.fa);
  if (d.st.jump && !sure) { const why = d.st.jump === 2 ? 'versteckt sich' : 'weicht geschickt aus'; delete d.st.jump; s.log.push({ t: 'dodge', w: ai, a: a.de, d: d.de, why }); return 0; }
  if (!sure && PD.firstDodge && !d.fd) { d.fd = 1; s.log.push({ t: 'dodge', w: ai, a: a.de, d: d.de, why: 'ist perfekt getarnt', pa: PD.n }); return 0; }
  if (!sure && PD.dodge && Math.random() < PD.dodge) { s.log.push({ t: 'dodge', w: ai, a: a.de, d: d.de, why: 'weicht aus', pa: PD.n }); return 0; }
  const m = effMult2(a.g, d.g), crit = Math.random() < 0.08 + (PA.crit || 0) ? 1.5 : 1, shell = d.st.shell ? 0.5 : 1, boost = a.st.boost || 1, vs = (opt.vs && opt.vs[d.g]) || 1;
  if (a.st.boost) delete a.st.boost;
  const pa = (firstA ? PA.first : 1) * (PA.dmgUp || 1) * (opt.multi ? (PA.multiUp || 1) : 1) * (PD.tough || 1) * ((PD.resist && PD.resist[a.g]) || 1) * (PD.lowShell && d.hp < d.max / 2 ? PD.lowShell : 1);
  a.fa = 1;
  const dmg = Math.max(1, Math.round(a.atk * power * m * vs * crit * shell * boost * pa * (0.85 + Math.random() * 0.15)));
  d.hp = Math.max(0, d.hp - dmg); a.ex = (a.ex || 0) + 5 + (d.hp <= 0 ? 10 : 0); a.on = 1; d.on = 1;
  s.log.push({ t: 'hit', w: ai, a: a.de, d: d.de, ag: a.g, dg: d.g, dmg, m: m * vs, crit: crit > 1, shell: shell < 1, hp: d.hp, max: d.max, fx: opt.fx || null, pa: firstA ? PA.n : null });
  // Faehigkeiten des Getroffenen wirken auf den Angreifer zurueck
  if (a.hp > 0) {
    const say = (txt, extra) => s.log.push({ t: 'passive', w: 1 - ai, a: d.de, n: PD.n, txt, o: a.de, ...(extra || {}) });
    if (PD.thorns) { const r = Math.max(1, Math.round(a.max * PD.thorns)); a.hp = Math.max(0, a.hp - r); say(a.de + ' verletzt sich (\u2212' + r + ' LP)', { dmg: r, hp: a.hp, max: a.max }); }
    if (PD.cPoison && !PA.antiPoison && !a.st.poison && Math.random() < PD.cPoison) { a.st.poison = 2; say(a.de + ' ist vergiftet'); }
    if (PD.cBlind && !PA.antiBlind && !a.st.blind && Math.random() < PD.cBlind) { a.st.blind = 1; say(a.de + ' ist verwirrt'); }
    if (PD.cSlow && !a.st.slow && Math.random() < PD.cSlow) { a.st.slow = 2; say(a.de + ' wird langsamer'); }
  }
  return dmg;
}
function doMove(s, ai, mi) {
  const A = s.p[ai], a = A.team[A.act], D = s.p[1 - ai];
  if (!a || a.hp <= 0) return;
  if (a.st.trap) { delete a.st.trap; s.log.push({ t: 'trap', w: ai, a: a.de }); return; }
  if (mi === 1 && a.cd > 0) mi = 0;
  const m = (a.mv || moveSet(a.sci, a.g))[mi] || a.mv[0];
  const PA = PA_(a);
  if (mi === 1) a.cd = Math.max(1, (m.cd || 3) - (PA.cdDown || 0));
  s.log.push({ t: mi ? 'spec' : 'move', w: ai, a: a.de, g: a.g, name: m.n, fx: m.fx || null, self: m.p ? 0 : 1 });
  if (a.st.blind && m.p) { delete a.st.blind; s.log.push({ t: 'blinded', w: ai, a: a.de }); }
  else {
    let dmg = 0, landed = !m.p;
    if (m.p) {
      if (m.miss && Math.random() < m.miss) s.log.push({ t: 'miss', w: ai, a: a.de });
      else for (let k = 0; k < (m.k || 1); k++) { if (a.hp <= 0) break; const x = hit2(s, ai, m.p, { sure: m.sure || k > 0, vs: m.vs, fx: m.fx, multi: (m.k || 1) > 1 }); dmg += x; if (x) landed = true; }
    }
    const d = D.team[D.act], heal = pct => { const h = Math.max(1, Math.round(a.max * pct)), o = a.hp; a.hp = Math.min(a.max, a.hp + h); return a.hp - o; };
    if (landed && d && d.hp > 0) {
      const PD = PA_(d);
      if (m.poison && !PD.antiPoison) { d.st.poison = Math.max(d.st.poison || 0, m.poison); s.log.push({ t: 'poisoned', w: ai, d: d.de }); }
      if (m.trap && !PD.antiTrap && Math.random() < m.trap + (PA.trapUp || 0)) { d.st.trap = 1; s.log.push({ t: 'trapped', w: ai, d: d.de }); }
      if (m.slow) d.st.slow = m.slow;
      if (m.blind && !PD.antiBlind) d.st.blind = 1;
      if (m.leech) { d.st.leech = m.leech; d.st.leechBy = ai; s.log.push({ t: 'leeched', w: ai, d: d.de }); }
    }
    if (m.drain && dmg) { const h = heal(Math.min(1, dmg * m.drain / a.max)); if (h) s.log.push({ t: 'heal', w: ai, a: a.de, h, hp: a.hp, max: a.max }); }
    if (m.heal && a.hp > 0) { const h = heal(m.heal); if (h) s.log.push({ t: 'heal', w: ai, a: a.de, h, hp: a.hp, max: a.max }); }
    if (m.clean) { delete a.st.poison; delete a.st.trap; }
    if (m.shell) { a.st.shell = m.shell; s.log.push({ t: 'shell', w: ai, a: a.de, h: 0, hp: a.hp, max: a.max }); }
    if (m.jump) a.st.jump = m.jump;
    if (m.fast) a.st.fast = m.fast;
    if (m.boost) a.st.boost = m.boost;
    if (m.regen) { a.st.regen = m.regen[0]; a.st.regenV = m.regen[1]; }
    if (m.recoil && dmg) { const r = Math.max(1, Math.round(a.max * m.recoil)); a.hp = Math.max(0, a.hp - r); s.log.push({ t: 'recoil', w: ai, a: a.de, dmg: r, hp: a.hp, max: a.max }); }
  }
}
function startMove(s, now) { s.phase = 'move'; s.acts = [null, null]; s.deadline = now + TURN_MOVE; }
function resolveMove(s, now) {
  const acts = s.acts; s.log.push({ t: 'turn', n: s.turn });
  for (const k of [0, 1]) { const a = acts[k]; if (a.t === 'swap') { const P = s.p[k], i = a.i; if (P.team[i] && P.team[i].hp > 0 && i !== P.act) { P.act = i; s.log.push({ t: 'swap', w: k, a: P.team[i].de }); } } }
  for (const k of speedOrder(s)) { if (acts[k].t === 'card') { playCard(s, k, acts[k].i); for (const j of [0, 1]) autoSwap(s, j); } }
  for (const k of speedOrder(s)) {
    if (acts[k].t === 'atk') doMove(s, k, acts[k].m ? 1 : 0);
    for (const j of [0, 1]) autoSwap(s, j);
    if (!alive(s.p[0]) || !alive(s.p[1])) break;
  }
  for (const k of [0, 1]) {
    const P = s.p[k];
    for (const t of P.team) { if (t.cd > 0) t.cd--; }
    const a = P.team[P.act];
    if (a && a.hp > 0) {
      if (a.st.poison) { const d = Math.max(1, Math.round(a.max * 0.08)); a.hp = Math.max(0, a.hp - d); a.st.poison--; if (!a.st.poison) delete a.st.poison; s.log.push({ t: 'poison', w: k, a: a.de, dmg: d, hp: a.hp, max: a.max }); }
      const PK = PA_(a);
      if (PK.regenR && a.hp > 0 && a.hp < a.max) { const h = Math.max(1, Math.round(a.max * PK.regenR)); a.hp = Math.min(a.max, a.hp + h); s.log.push({ t: a.g === 'P' ? 'sun' : 'regen', w: k, a: a.de, h, hp: a.hp, max: a.max, pa: PK.n }); }
      if (a.st.leech && a.hp > 0) {
        const x = Math.min(a.hp, Math.max(1, Math.round(a.max * 0.07))); a.hp -= x; const S2 = s.p[a.st.leechBy], b2 = S2 && S2.team[S2.act]; let h = 0;
        if (b2 && b2.hp > 0) { const o = b2.hp; b2.hp = Math.min(b2.max, b2.hp + x); h = b2.hp - o; }
        s.log.push({ t: 'leech', w: k, a: a.de, dmg: x, hp: a.hp, max: a.max, by: a.st.leechBy, b: b2 ? b2.de : '', h, bhp: b2 ? b2.hp : 0, bmax: b2 ? b2.max : 0 });
        a.st.leech--; if (!a.st.leech) { delete a.st.leech; delete a.st.leechBy; }
      }
      if (a.st.regen && a.hp > 0) { const h = Math.max(1, Math.round(a.max * a.st.regenV)); const o = a.hp; a.hp = Math.min(a.max, a.hp + h); if (a.hp > o) s.log.push({ t: 'regen', w: k, a: a.de, h: a.hp - o, hp: a.hp, max: a.max }); a.st.regen--; if (!a.st.regen) { delete a.st.regen; delete a.st.regenV; } }
      if (a.st.shell) { a.st.shell--; if (!a.st.shell) delete a.st.shell; }
      for (const x of ['fast', 'slow']) if (a.st[x]) { a.st[x]--; if (!a.st[x]) delete a.st[x]; }
    }
    autoSwap(s, k);
  }
  s.turn++; s.ev = (s.ev || 0) + 1;
  const a0 = alive(s.p[0]), a1 = alive(s.p[1]);
  if (!a0 || !a1) finish(s, a0 ? 0 : a1 ? 1 : -1, 'besiegt');
  else if (s.turn > 40) { const hp = k => s.p[k].team.reduce((x, t) => x + t.hp / t.max, 0); finish(s, hp(0) > hp(1) ? 0 : hp(1) > hp(0) ? 1 : -1, 'Zeitlimit'); }
  else startMove(s, now);
}
function botMove(s) {
  const lv = s.bot, B = s.p[1], a = B.team[B.act], O = s.p[0], o = O.team[O.act];
  if (lv >= 2 && a.hp < a.max * 0.3 && Math.random() < 0.5) {
    const i = B.team.findIndex((t, k) => k !== B.act && t.hp > t.max * 0.5 && effMult2(o.g, t.g) <= 1);
    if (i >= 0) return { t: 'swap', i };
  }
  const free = (B.cards || []).map((c, k) => ({ c, k })).filter(x => !x.c.used);
  if (free.length && Math.random() < 0.15 * lv) { const x = free[0]; const heal = ['heal', 'nectar', 'regen'].includes(CARDS[x.c.sci].fx); if (!heal || a.hp < a.max * 0.6) return { t: 'card', i: x.k }; }
  const sp = a.mv && a.mv[1], useSp = a.cd === 0 && sp && (!sp.p ? (sp.heal ? a.hp < a.max * 0.7 : Math.random() < 0.5) : Math.random() < [0.4, 0.55, 0.7][lv - 1]);
  return { t: 'atk', m: useSp ? 1 : 0 };
}
// Neuer Schluessel: Codes werden beim naechsten Speichern/Anmelden ueber den eigenen Spielstand bestaetigt und umgestellt
async function codeOK(env, pid, code, row) {
  const h = await hmac(env.SECRET, 'code|' + code);
  if (row.code_hash === h) return true;
  let d = {}; try { d = JSON.parse(row.data || '{}'); } catch (e) {}
  if (!code || String(d.code || '').toUpperCase() !== String(code).toUpperCase()) return false;
  await env.DB.prepare('UPDATE players SET code_hash = ? WHERE pid = ?').bind(h, pid).run();
  row.code_hash = h; return true;
}
async function findByCode(env, code, school) {
  const h = await hmac(env.SECRET, 'code|' + code);
  let r = (await env.DB.prepare('SELECT pid, name, cls, data, code_hash FROM players WHERE code_hash = ? AND school = ?').bind(h, school).all()).results[0];
  if (r) return r;
  r = (await env.DB.prepare('SELECT pid, name, cls, data, code_hash FROM players WHERE school = ? AND data LIKE ? LIMIT 1').bind(school, '%"code":"' + code + '"%').all()).results[0];
  return r && await codeOK(env, r.pid, code, r) ? r : null;
}
let duelReady = false;
// Datum und Stunde in deutscher Zeit (fuer die Nutzungsstatistik)
function berlin(ms) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const g = t => (p.find(x => x.type === t) || {}).value || '0';
  return { day: g('year') + '-' + g('month') + '-' + g('day'), hour: +g('hour') % 24 };
}
const TRAFFIC_DAYS = 120;            // Nutzungsstatistik: nur pseudonyme Kennung je Stunde, nach 120 Tagen geloescht

async function ensureDuel(db) {
  if (duelReady) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS duel_live (code TEXT PRIMARY KEY, school TEXT, data TEXT, v INTEGER, updated INTEGER)').run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS duel_results (id INTEGER PRIMARY KEY AUTOINCREMENT, school TEXT, a_key TEXT, a_name TEXT, a_cls TEXT,
    b_key TEXT, b_name TEXT, b_cls TEXT, winner INTEGER, created INTEGER)`).run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_duel ON duel_results (school, created)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS mon_xp (pid TEXT, sci TEXT, xp INTEGER, PRIMARY KEY (pid, sci))').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS duel_presence (pid TEXT PRIMARY KEY, school TEXT, name TEXT, cls TEXT, chr TEXT, stage INTEGER, busy INTEGER, seen INTEGER)').run();
  try { await db.prepare('ALTER TABLE duel_live ADD COLUMN target TEXT').run(); } catch (e) { /* Spalte gibt es schon */ }
  try { await db.prepare('ALTER TABLE duel_presence ADD COLUMN lat REAL').run(); } catch (e) { /* gibt es schon */ }
  try { await db.prepare('ALTER TABLE duel_presence ADD COLUMN lng REAL').run(); } catch (e) { /* gibt es schon */ }
  await db.prepare('CREATE TABLE IF NOT EXISTS traffic (day TEXT, hour INTEGER, school TEXT, pid TEXT, cls TEXT, PRIMARY KEY (day, hour, school, pid))').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_traffic ON traffic (school, day)').run();
  duelReady = true;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    const schools = String(env.SCHOOLS || '').split(',').map(s => s.trim()).filter(Boolean);

    // Artfotos von Wikipedia/Wikimedia Commons (30 Tage zwischengespeichert, Bilder laufen \u00fcber diesen Server)
    if (url.pathname === '/img' && req.method === 'GET') {
      const sci = String(url.searchParams.get('sci') || '').trim();
      if (!/^[A-Za-z][A-Za-z .\-\u00d7]{2,80}$/.test(sci)) return json({ error: 'ung\u00fcltig' }, 400);
      const ck = new Request('https://cache.artenquest/img2/' + encodeURIComponent(sci));
      const hit = await caches.default.match(ck); if (hit) return new Response(hit.body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
      const UA = { 'User-Agent': 'ArtenQuest/1.0 (Schulprojekt Friedrich-Ebert-Schule Ratingen; https://mindcraft-fes.github.io/artenquest/)' };
      let res = null, failed = false, inat = null;
      // 1. Wahl: iNaturalist-Standardfoto (zeigt die Art selbst), nur mit freier Lizenz
      try {
        const r = await fetch('https://api.inaturalist.org/v1/taxa?q=' + encodeURIComponent(sci) + '&per_page=5&locale=de', { headers: UA });
        if (r.ok) {
          const j = await r.json();
          const t = (j.results || []).find(x => String(x.name || '').toLowerCase() === sci.toLowerCase()) || null;
          const ph = t && t.default_photo;
          if (ph && ph.medium_url && ph.license_code && /^cc/.test(ph.license_code)) {
            const strip = x => String(x || '').replace(/\(c\)\s*/i, '').replace(/,?\s*(some|all|no) rights reserved.*$/i, '').trim();
            inat = { thumb: ph.medium_url, page: 'https://www.inaturalist.org/taxa/' + t.id, file: '', author: strip(ph.attribution).slice(0, 60), lic: String(ph.license_code).toUpperCase().replace(/^CC-/, 'CC '), filePage: 'https://www.inaturalist.org/photos/' + ph.id };
          }
        }
      } catch (e) { /* weiter mit Wikipedia */ }
      if (inat) res = inat;
      for (const L of (res ? [] : ['de', 'en'])) {
        try {
          const r = await fetch(`https://${L}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(sci)}&redirects=1&prop=pageimages|info&piprop=thumbnail|name&pithumbsize=480&inprop=url&format=json`, { headers: UA });
          if (!r.ok) { failed = true; continue; }
          const j = await r.json(); const pg = Object.values((j.query && j.query.pages) || {})[0];
          if (!pg || pg.missing !== undefined || !pg.thumbnail || !pg.pageimage) continue;
          res = { thumb: pg.thumbnail.source, page: pg.fullurl, file: pg.pageimage, lang: L }; break;
        } catch (e) { failed = true; }
      }
      if (res && !inat) {
        try {
          const r = await fetch(`https://${res.lang}.wikipedia.org/w/api.php?action=query&titles=File:${encodeURIComponent(res.file)}&prop=imageinfo&iiprop=extmetadata&format=json`, { headers: UA });
          const j = await r.json(); const pg = Object.values(j.query.pages)[0]; const md = (pg.imageinfo && pg.imageinfo[0].extmetadata) || {};
          if (md.NonFree && String(md.NonFree.value) !== 'false') res = null;
          else {
            const strip = x => String(x || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
            res.author = strip(md.Artist && md.Artist.value).slice(0, 60); res.lic = strip(md.LicenseShortName && md.LicenseShortName.value);
            res.filePage = 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(res.file.replace(/ /g, '_'));
          }
        } catch (e) { failed = true; }
      }
      if (!res && failed) return json({ error: 'Wikipedia gerade nicht erreichbar' }, 503);
      const out = { img: res ? { src: url.origin + '/imgf?u=' + encodeURIComponent(res.thumb), orig: res.thumb, page: res.page, file: res.file, author: res.author || '', lic: res.lic || '', filePage: res.filePage || '' } : null };
      const body = JSON.stringify(out);
      await caches.default.put(ck, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + (res ? 2592000 : 86400) } }));
      return new Response(body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    }
    // Vogelstimme zu einer Art (Tonaufnahmen von observation.org), 7 Tage zwischengespeichert
    if (url.pathname === '/snd' && req.method === 'GET') {
      const sci = String(url.searchParams.get('sci') || '').trim();
      if (!/^[A-Za-z][A-Za-z .\-]{2,80}$/.test(sci)) return json({ error: 'ung\u00fcltig' }, 400);
      const ck = new Request('https://cache.artenquest/snd4/' + encodeURIComponent(sci));
      const fresh = url.searchParams.has('fresh');
      const hit = fresh ? null : await caches.default.match(ck); if (hit) return new Response(hit.body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
      const H = { 'Accept-Language': 'de' }; if (env.OBS_TOKEN) H['Authorization'] = 'Bearer ' + env.OBS_TOKEN;
      let list = []; const xc = { key: !!env.XC_KEY, tries: [] };
      // 1. Wahl: xeno-canto (beste Aufnahmen, Qualitaet A, Gesang; braucht kostenlosen Schluessel XC_KEY)
      if (env.XC_KEY) try {
        const len = s => { const m = String(s || '').split(':').map(Number); return m.length === 2 ? m[0] * 60 + m[1] : 999; };
        for (const q of [' q:A type:song cnt:germany', ' q:A type:song', ' q:A', ' q:B']) {
          const r = await fetch('https://xeno-canto.org/api/3/recordings?per_page=50&key=' + encodeURIComponent(env.XC_KEY) + '&query=' + encodeURIComponent('sp:"' + sci.toLowerCase() + '"' + q), { headers: { 'User-Agent': 'ArtenQuest/1.0 (Schulprojekt Friedrich-Ebert-Schule Ratingen; https://mindcraft-fes.github.io/artenquest/)' } });
          if (!r.ok) { xc.tries.push({ q, status: r.status, msg: (await r.text()).slice(0, 200) }); continue; }
          const j = await r.json();
          xc.tries.push({ q, status: r.status, found: (j.recordings || []).length, first: (j.recordings || [])[0] ? { file: j.recordings[0].file, lic: j.recordings[0].lic, length: j.recordings[0].length } : null });
          const R = (j.recordings || []).filter(x => /creativecommons/.test(String(x.lic || '')) && /^https:\/\/(www\.)?xeno-canto\.org\/\d+\/download$/.test(String(x.file || '').replace(/^\/\//, 'https://')) && len(x.length) >= 6 && len(x.length) <= 60)
            .sort((a, b) => Math.abs(len(a.length) - 20) - Math.abs(len(b.length) - 20));
          for (const x of R.slice(0, 6)) list.push({ u: String(x.file).replace(/^\/\//, 'https://'), page: 'https://xeno-canto.org/' + x.id, by: String(x.rec || '').slice(0, 60), lic: 'CC ' + String(x.lic).replace(/.*licenses\//, '').replace(/\/.*$/, '').toUpperCase(), src: 'xeno-canto' });
          if (list.length >= 3) break;
        }
      } catch (e) { xc.err = String(e && e.message || e).slice(0, 200); }
      // 2. Wahl: iNaturalist (Forschungsqualitaet, freie Lizenz, ohne Schluessel)
      try {
        const UA = { 'User-Agent': 'ArtenQuest/1.0 (Schulprojekt Friedrich-Ebert-Schule Ratingen; https://mindcraft-fes.github.io/artenquest/)' };
        if (list.length < 3) for (const q of ['&quality_grade=research&place_id=7207', '&quality_grade=research', '']) {
          const r = await fetch('https://api.inaturalist.org/v1/observations?sounds=true&per_page=30&order_by=votes&taxon_name=' + encodeURIComponent(sci) + q, { headers: UA });
          if (!r.ok) continue;
          const j = await r.json();
          for (const o of (j.results || [])) for (const snd of (o.sounds || [])) {
            const u = String(snd.file_url || '').replace(/^http:/, 'https:');
            if (!/^cc/i.test(String(snd.license_code || ''))) continue;
            if (!/^https:\/\/(static\.inaturalist\.org|inaturalist-open-data\.s3\.amazonaws\.com)\/sounds\/[\w\-\.\/]+\.(mp3|wav|m4a|ogg)(\?\d+)?$/i.test(u)) continue;
            if (!list.some(x => x.u === u)) list.push({ u, page: 'https://www.inaturalist.org/observations/' + o.id, by: String(snd.attribution || '').replace(/\(c\)\s*/i, '').replace(/,?\s*(some|all|no) rights reserved.*$/i, '').trim().slice(0, 60), lic: String(snd.license_code).toUpperCase().replace(/^CC-/, 'CC '), src: 'iNaturalist' });
          }
          if (list.length >= 3) break;
        }
      } catch (e) { /* weiter mit observation.org */ }
      if (list.length < 3) try {
        const s = await (await fetch('https://observation.org/api/v1/species/search/?q=' + encodeURIComponent(sci), { headers: H })).json();
        const sp = (s.results || []).find(x => String(x.scientific_name || '').toLowerCase() === sci.toLowerCase()) || (s.results || [])[0];
        if (sp && sp.id) {
          for (const off of [0, 100, 200]) {
            const o = await (await fetch(`https://observation.org/api/v1/species/${sp.id}/observations/?limit=100&offset=${off}`, { headers: H })).json();
            for (const r of (o.results || [])) for (const u of (r.sounds || [])) if (/^https:\/\/observation\.org\/media\/sound\/[\w\-\.\/]+\.(mp3|wav|m4a|ogg)$/i.test(u)) list.push({ u, page: 'https://observation.org/observation/' + r.id + '/' });
            if (list.length >= 6 || !(o.results || []).length) break;
          }
        }
      } catch (e) { /* kein Ton */ }
      const out = { sounds: list.slice(0, 6).map(x => ({ src: url.origin + '/sndf?u=' + encodeURIComponent(x.u), page: x.page, by: x.by || '', lic: x.lic || '', from: x.src || 'observation.org' })), xc };
      const body = JSON.stringify(out);
      await caches.default.put(ck, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + (list.length && list[0].src === 'xeno-canto' ? 604800 : 3600) } }));
      return new Response(body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    }
    if (url.pathname === '/sndf' && req.method === 'GET') {
      const u = String(url.searchParams.get('u') || '');
      if (!/^https:\/\/observation\.org\/media\/sound\/[\w\-\.\/]+\.(mp3|wav|m4a|ogg)$/i.test(u) && !/^https:\/\/(static\.inaturalist\.org|inaturalist-open-data\.s3\.amazonaws\.com)\/sounds\/[\w\-\.\/]+\.(mp3|wav|m4a|ogg)(\?\d+)?$/i.test(u) && !/^https:\/\/(www\.)?xeno-canto\.org\/\d+\/download$/.test(u)) return new Response('Nicht erlaubt', { status: 400, headers: cors });
      const ck = new Request('https://cache.artenquest/sndf/' + encodeURIComponent(u));
      const hit = await caches.default.match(ck); if (hit) return hit;
      const r = await fetch(u, { headers: { 'User-Agent': 'ArtenQuest/1.0 (Schulprojekt Friedrich-Ebert-Schule Ratingen)' } });
      if (!r.ok) return new Response('Ton nicht verf\u00fcgbar', { status: 502, headers: cors });
      const resp = new Response(r.body, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'audio/mpeg', 'Cache-Control': 'public, max-age=2592000', 'Access-Control-Allow-Origin': '*' } });
      await caches.default.put(ck, resp.clone());
      return resp;
    }
    if (url.pathname === '/imgf' && req.method === 'GET') {
      const u = String(url.searchParams.get('u') || '');
      if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/[a-z]+\/thumb\/[^#]+$/.test(u) && !/^https:\/\/(inaturalist-open-data\.s3\.amazonaws\.com|static\.inaturalist\.org)\/photos\/\d+\/(medium|large|small)\.(jpe?g|png)(\?\d+)?$/i.test(u)) return new Response('Nicht erlaubt', { status: 400 });
      const ck = new Request('https://cache.artenquest/imgf/' + encodeURIComponent(u));
      const hit = await caches.default.match(ck); if (hit) return hit;
      const r = await fetch(u, { headers: { 'User-Agent': 'ArtenQuest/1.0 (Schulprojekt Friedrich-Ebert-Schule Ratingen; https://mindcraft-fes.github.io/artenquest/)' } });
      if (!r.ok) return new Response('Bild nicht verf\u00fcgbar', { status: 502 });
      const resp = new Response(r.body, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'image/jpeg', 'Cache-Control': 'public, max-age=2592000', 'Access-Control-Allow-Origin': '*' } });
      await caches.default.put(ck, resp.clone());
      return resp;
    }

    // Ortssuche (OpenStreetMap Nominatim), einen Tag zwischengespeichert
    if (url.pathname === '/geo' && req.method === 'GET') {
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 120);
      if (q.length < 2) return json([]);
      const target = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=de,nl,be,at,ch,lu&accept-language=de&q=' + encodeURIComponent(q);
      const cache = caches.default, ck = new Request(target);
      let res = await cache.match(ck);
      if (!res) {
        const r = await fetch(target, { headers: { 'User-Agent': 'ArtenQuest Schul-App (Cloudflare Worker)', 'Accept-Language': 'de' } });
        if (!r.ok) return json({ error: 'Ortssuche nicht erreichbar' }, 502);
        const list = (await r.json()).map(o => ({ name: o.display_name, lat: +o.lat, lng: +o.lon, type: o.type, bbox: (o.boundingbox || []).map(Number) }));
        res = new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=86400' } });
        await cache.put(ck, res.clone());
      }
      return new Response(res.body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    }

    // Artsuche und Fundorte einer Art (observation.org)
    if (req.method === 'GET' && (url.pathname === '/api/v1/species/search/' || /^\/api\/v1\/species\/\d+\/observations\/$/.test(url.pathname))) {
      const r = await proxy(req, url, env);
      const h = new Headers(r.headers); for (const [k, v] of Object.entries(cors)) h.set(k, v);
      return new Response(r.body, { status: r.status, headers: h });
    }

    // Radar: Meldungen von observation.org
    if (url.pathname === '/api/v1/observations/around-point/' && req.method === 'GET') {
      const r = await proxy(req, url, env);
      const h = new Headers(r.headers); for (const [k, v] of Object.entries(cors)) h.set(k, v);
      return new Response(r.body, { status: r.status, headers: h });
    }

    // Bilderkennung: weiterleiten und jede erkannte Art unterschreiben
    if (url.pathname === '/api/identify-proxy/v1/' && req.method === 'POST') {
      const r = await proxy(req, url, env);
      const text = await r.text();
      if (!r.ok) return new Response(text, { status: r.status, headers: cors });
      let j; try { j = JSON.parse(text); } catch (e) { return new Response(text, { status: 502, headers: cors }); }
      const ts = Date.now();
      const aq = [];
      if (env.SECRET) for (const p of predictions(j).filter(p => !EXCLUDE.has(p.sci))) {
        const prob = Math.round(p.prob * 1000) / 1000;
        aq.push({ sci: p.sci, prob, ts, sig: await hmac(env.SECRET, `${p.sci}|${prob}|${ts}`) });
      }
      return json(Array.isArray(j) ? { predictions: j, aq } : { ...j, aq });
    }

    // Schulfund melden
    if (url.pathname === '/aq/find' && req.method === 'POST') {
      if (!env.DB || !env.SECRET) return json({ error: 'Server nicht eingerichtet' }, 500);
      let b; try { b = await req.json(); } catch (e) { return json({ error: 'ung\u00fcltig' }, 400); }
      const t = b && b.tok;
      if (!schools.includes(b.school)) return json({ error: 'Schule unbekannt' }, 403);
      if (!t || t.sci !== b.sci || typeof t.sig !== 'string') return json({ error: 'keine Erkennung' }, 403);
      if (EXCLUDE.has(t.sci)) return json({ error: 'Haustiere z\u00e4hlen nicht' }, 403);
      if (await hmac(env.SECRET, `${t.sci}|${t.prob}|${t.ts}`) !== t.sig) return json({ error: 'Erkennung ung\u00fcltig' }, 403);
      if (Date.now() - t.ts > TOKEN_MAX_AGE) return json({ error: 'Erkennung zu alt' }, 403);
      if (t.prob < MIN_SHARE_PROB) return json({ error: 'Erkennung zu unsicher' }, 403);
      const lat = +b.lat, lng = +b.lng;
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return json({ error: 'Ort ung\u00fcltig' }, 400);
      const rl = v => +(Math.round(v / GRID) * GRID).toFixed(4);
      const now = Date.now();
      const pid = /^[a-z0-9]{8,32}$/.test(b.pid || '') ? b.pid : null;
      const name = nameOK(b.name) ? b.name : null;
      const cls = /^[A-Za-z0-9\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\- ]{1,12}$/.test(String(b.cls || '').trim()) ? String(b.cls).trim().toLowerCase() : null;
      await ensureTable(env.DB);
      try {
        await env.DB.prepare('INSERT INTO finds (school, sci, de, g, r, prob, lat, lng, created, visible, sig, pid, name, cls) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(b.school, t.sci, String(b.de || '').slice(0, 80), String(b.g || 'I').slice(0, 1), RARITY[t.sci] || 1, t.prob, rl(lat), rl(lng), now, now + DELAY_MS, t.sig, pid, name, cls).run();
      } catch (e) { return json({ error: 'schon gemeldet' }, 409); }
      return json({ ok: true, visibleInMinutes: DELAY_MS / 60000 });
    }

    // Schulfunde abrufen
    if (url.pathname === '/aq/finds' && req.method === 'GET') {
      if (!env.DB) return json({ finds: [] });
      const school = url.searchParams.get('school');
      if (!schools.includes(school)) return json({ error: 'Schule unbekannt' }, 403);
      const lat = +url.searchParams.get('lat'), lng = +url.searchParams.get('lng');
      const now = Date.now();
      await ensureTable(env.DB);
      await env.DB.prepare('DELETE FROM finds WHERE created < ?').bind(now - RANK_DAYS * 864e5).run();
      await env.DB.prepare('UPDATE finds SET lat = NULL, lng = NULL WHERE created < ? AND lat IS NOT NULL').bind(now - KEEP_DAYS * 864e5).run();
      await env.DB.prepare('DELETE FROM players WHERE updated < ?').bind(now - RANK_DAYS * 864e5).run();
      await env.DB.prepare(`DELETE FROM finds WHERE sci IN (${[...EXCLUDE].map(() => '?').join(',')})`).bind(...EXCLUDE).run();
      const { results } = await env.DB.prepare(
        'SELECT sci, de, g, r, prob, lat, lng, created, name FROM finds WHERE school = ? AND visible <= ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? ORDER BY visible DESC LIMIT 300')
        .bind(school, now, lat - 0.1, lat + 0.1, lng - 0.16, lng + 0.16).all();
      return json({ finds: results || [] });
    }

    // Spielstand sichern (nur mit passendem Forscher-Code)
    if (url.pathname === '/aq/save' && req.method === 'POST') {
      if (!env.DB || !env.SECRET) return json({ error: 'Server nicht eingerichtet' }, 500);
      const raw = await req.text();
      if (raw.length > MAX_SAVE + 2000) return json({ error: 'Spielstand zu gro\u00df' }, 413);
      let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'ung\u00fcltig' }, 400); }
      if (!schools.includes(b.school)) return json({ error: 'Schule unbekannt' }, 403);
      if (!/^[a-z0-9]{8,32}$/.test(b.pid || '') || !CODE_RE.test(b.code || '') || typeof b.data !== 'string' || b.data.length > MAX_SAVE) return json({ error: 'ung\u00fcltig' }, 400);
      const hash = await hmac(env.SECRET, 'code|' + b.code);
      await ensureTable(env.DB);
      const row = (await env.DB.prepare('SELECT code_hash, data, name, cls FROM players WHERE pid = ?').bind(b.pid).all()).results[0];
      if (row && !(await codeOK(env, b.pid, b.code, row))) return json({ error: 'Code passt nicht' }, 403);
      if (b.name && !nameOK(b.name)) return json({ error: 'Name nicht erlaubt' }, 400);
      const name = nameOK(b.name) ? b.name : null;
      if (name && (!row || row.name !== name)) {
        const dup = (await env.DB.prepare('SELECT pid FROM players WHERE school = ? AND lower(name) = lower(?) AND pid <> ? LIMIT 1').bind(b.school, name, b.pid).all()).results.length;
        if (dup) return json({ error: 'Name schon vergeben' }, 409);
      }
      const cls = /^[A-Za-z0-9\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\- ]{1,12}$/.test(String(b.cls || '').trim()) ? String(b.cls).trim().toLowerCase() : null;
      try {
        await env.DB.prepare(`INSERT INTO players (pid, school, code_hash, name, cls, data, updated) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(pid) DO UPDATE SET name = excluded.name, cls = excluded.cls, data = excluded.data, updated = excluded.updated`)
          .bind(b.pid, b.school, hash, name, cls, b.data, Date.now()).run();
      } catch (e) { return json({ error: 'Code schon vergeben' }, 409); }
      // Umbenannt: alte Funde, Duell-Ergebnisse und Herzen auf den neuen Namen umstellen
      if (row && row.name && name && row.name !== name) {
        try {
          const ocls = row.cls || '', ncls = cls || '', ok = row.name + '|' + ocls, nk = name + '|' + ncls;
          await env.DB.prepare('UPDATE finds SET name = ? WHERE pid = ? AND school = ?').bind(name, b.pid, b.school).run();
          await env.DB.prepare('UPDATE duel_results SET a_key = ?, a_name = ? WHERE school = ? AND a_key = ?').bind(nk, name, b.school, ok).run();
          await env.DB.prepare('UPDATE duel_results SET b_key = ?, b_name = ? WHERE school = ? AND b_key = ?').bind(nk, name, b.school, ok).run();
          await env.DB.prepare('UPDATE likes SET to_key = ? WHERE school = ? AND to_key = ?').bind(nk, b.school, ok).run();
        } catch (e) { /* nicht kritisch */ }
      }
      return json({ ok: true, saved: Date.now() });
    }

    // Spielstand mit Forscher-Code laden
    if (url.pathname === '/aq/restore' && req.method === 'POST') {
      if (!env.DB || !env.SECRET) return json({ error: 'Server nicht eingerichtet' }, 500);
      let b; try { b = await req.json(); } catch (e) { return json({ error: 'ung\u00fcltig' }, 400); }
      const code = String(b.code || '').trim().toUpperCase().replace(/\s+/g, '').replace(/^([A-Z]+)([2-9A-HJ-NP-Z]{5})$/, '$1-$2');
      if (!schools.includes(b.school) || !CODE_RE.test(code)) return json({ error: 'Code ung\u00fcltig' }, 400);
      await ensureTable(env.DB);
      const row = await findByCode(env, code, b.school);
      if (!row) return json({ error: 'Code nicht gefunden' }, 404);
      return json({ ok: true, code, pid: row.pid, name: row.name, cls: row.cls, data: row.data });
    }

    // Likes fuer Arten in fremden Sammlungen
    if (url.pathname === '/aq/like' && req.method === 'POST') {
      if (!env.DB || !env.SECRET) return json({ error: 'Server nicht eingerichtet' }, 500);
      let b; try { b = await req.json(); } catch (e) { return json({ error: 'ung\u00fcltig' }, 400); }
      const key = String(b.key || '').slice(0, 120), sci = String(b.sci || '').slice(0, 80);
      if (!schools.includes(b.school) || !/^[a-z0-9]{8,32}$/.test(b.pid || '') || !CODE_RE.test(b.code || '') || !key || !sci) return json({ error: 'ung\u00fcltig' }, 400);
      await ensureTable(env.DB);
      const me = await findByCode(env, String(b.code), b.school);
      if (!me || me.pid !== b.pid) return json({ error: 'nicht erlaubt' }, 403);
      const has = (await env.DB.prepare('SELECT 1 AS x FROM likes WHERE from_pid = ? AND to_key = ? AND sci = ?').bind(b.pid, key, sci).all()).results.length > 0;
      if (has) await env.DB.prepare('DELETE FROM likes WHERE from_pid = ? AND to_key = ? AND sci = ?').bind(b.pid, key, sci).run();
      else {
        const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM likes WHERE from_pid = ? AND created > ?').bind(b.pid, Date.now() - 864e5).all()).results[0].n;
        if (n >= 100) return json({ error: 'Heute schon genug Herzen verteilt' }, 429);
        await env.DB.prepare('INSERT INTO likes (school, from_pid, to_key, sci, created) VALUES (?,?,?,?,?)').bind(b.school, b.pid, key, sci, Date.now()).run();
      }
      const c = (await env.DB.prepare('SELECT COUNT(*) AS n FROM likes WHERE to_key = ? AND sci = ? AND school = ?').bind(key, sci, b.school).all()).results[0].n;
      return json({ liked: !has, n: c });
    }

    // Sammlung eines Spielers ansehen (ohne Fundorte)
    if (url.pathname === '/aq/player' && req.method === 'GET') {
      if (!env.DB) return json({ error: 'Server nicht eingerichtet' }, 500);
      const school = url.searchParams.get('school'), key = String(url.searchParams.get('key') || '');
      if (!schools.includes(school) || !key) return json({ error: 'ung\u00fcltig' }, 400);
      await ensureTable(env.DB);
      let rows, frows;
      if (key.startsWith('pid:')) {
        const pid = key.slice(4);
        rows = (await env.DB.prepare('SELECT name, cls, data FROM players WHERE school = ? AND pid = ?').bind(school, pid).all()).results || [];
        frows = (await env.DB.prepare('SELECT sci, MAX(de) AS de, MAX(g) AS g, MAX(r) AS r, MIN(created) AS first, COUNT(*) AS n, MAX(name) AS name, MAX(cls) AS cls FROM finds WHERE school = ? AND pid = ? GROUP BY sci').bind(school, pid).all()).results || [];
      } else {
        const i = key.lastIndexOf('|'), name = key.slice(0, i), cls = key.slice(i + 1);
        rows = (await env.DB.prepare("SELECT name, cls, data FROM players WHERE school = ? AND name = ? AND IFNULL(cls, '') = ? ORDER BY updated DESC").bind(school, name, cls).all()).results || [];
        frows = (await env.DB.prepare("SELECT sci, MAX(de) AS de, MAX(g) AS g, MAX(r) AS r, MIN(created) AS first, COUNT(*) AS n, MAX(name) AS name, MAX(cls) AS cls FROM finds WHERE school = ? AND name = ? AND IFNULL(cls, '') = ? GROUP BY sci").bind(school, name, cls).all()).results || [];
      }
      const out = new Map(); let xp = 0, name = null, cls = null, extra = {}, look = null;
      for (const row of rows) {
        name = name || row.name; cls = cls || row.cls;
        let d = null; try { d = JSON.parse(row.data || '{}'); } catch (e) {}
        if (!d || typeof d !== 'object') continue;
        xp = Math.max(xp, +d.xp || 0);
        if (!look && d.look && typeof d.look === 'object') { look = {}; for (const k of ['skin', 'hair', 'hat', 'jacket', 'pack', 'tool', 'cape', 'pet', 'aura', 'char']) if (/^[a-z0-9]{1,12}$/.test(String(d.look[k] || ''))) look[k] = String(d.look[k]); }
        for (const [sci, f] of Object.entries(d.finds || {})) { if (EXCLUDE.has(sci)) continue; const o = out.get(sci) || { sci, n: 0, d: null }; o.n = Math.max(o.n, +(f && f.n) || 1); o.d = (f && f.d) || o.d; out.set(sci, o); }
        for (const [sci, e] of Object.entries(d.extra || {})) if (e && typeof e === 'object') extra[sci] = { de: String(e.de || '').slice(0, 80), g: String(e.g || 'I').slice(0, 1), r: Math.min(4, Math.max(1, +e.r || 1)) };
      }
      for (const f of frows) {
        if (EXCLUDE.has(f.sci)) continue;
        name = name || f.name; cls = cls || f.cls;
        const o = out.get(f.sci) || { sci: f.sci, n: f.n, d: new Date(f.first).toISOString().slice(0, 10) }; o.shared = true; out.set(f.sci, o);
        if (!extra[f.sci] && f.de) extra[f.sci] = { de: f.de, g: f.g, r: f.r };
      }
      const likes = {};
      for (const r of ((await env.DB.prepare('SELECT sci, COUNT(*) AS n, MAX(CASE WHEN from_pid = ? THEN 1 ELSE 0 END) AS me FROM likes WHERE school = ? AND to_key = ? GROUP BY sci').bind(String(url.searchParams.get('me') || ''), school, key).all()).results || [])) likes[r.sci] = [r.n, r.me];
      return json({ name: name || 'Forscher:in', cls, xp, look, finds: [...out.values()], extra, likes });
    }

    // Ranking: Punkte je Art und Spieler (jede Art z\u00e4hlt einmal, seltene mehr)
    // Schulziel, Klasse gegen Klasse (pro Kopf), Schul-Raid, Art der Woche
    if (url.pathname === '/aq/school' && req.method === 'GET') {
      const school = url.searchParams.get('school');
      if (!schools.includes(school)) return json({ error: 'Schule unbekannt' }, 403);
      const goal = Math.max(10, +env.GOAL || 150);
      const cfg = { goal, goalText: env.GOAL_TEXT || '', wotw: env.WOTW || '', raid: env.RAID || '' };
      if (!env.DB) return json({ ...cfg, species: 0, finds: 0, week: 0, classes: [], raidFinders: [] });
      await ensureTable(env.DB);
      const now = Date.now(), half = now - RANK_DAYS * 864e5;
      const d = new Date(now); const wd = (d.getUTCDay() + 6) % 7; d.setUTCHours(0, 0, 0, 0); const weekStart = d.getTime() - wd * 864e5;
      const tot = await env.DB.prepare('SELECT COUNT(DISTINCT sci) AS sp, COUNT(*) AS n FROM finds WHERE school = ? AND created >= ?').bind(school, half).first();
      const firstSeen = (await env.DB.prepare('SELECT sci, MIN(created) AS t FROM finds WHERE school = ? AND created >= ? GROUP BY sci').bind(school, half).all()).results || [];
      const weekNew = firstSeen.filter(x => x.t >= weekStart).length;
      // Klasse gegen Klasse: letzte 30 Tage, Punkte pro aktivem Kopf
      const since = now - 30 * 864e5;
      const rows = (await env.DB.prepare(`SELECT pid, cls, sci, ${PTS} AS pts FROM finds WHERE school = ? AND created >= ? AND pid IS NOT NULL AND cls IS NOT NULL AND cls != ''`).bind(school, since).all()).results || [];
      const act = (await env.DB.prepare("SELECT pid, cls FROM players WHERE school = ? AND updated >= ? AND cls IS NOT NULL AND cls != ''").bind(school, since).all()).results || [];
      const C = new Map();
      const getC = c => { c = String(c).trim().toLowerCase(); if (!C.has(c)) C.set(c, { cls: c, heads: new Set(), sp: new Map(), species: new Set() }); return C.get(c); };
      for (const a of act) getC(a.cls).heads.add(a.pid);
      for (const r of rows) { const c = getC(r.cls); c.heads.add(r.pid); const k = r.pid + '|' + r.sci; c.sp.set(k, Math.max(c.sp.get(k) || 0, r.pts)); c.species.add(r.sci); }
      const classes = [...C.values()].map(c => { const pts = [...c.sp.values()].reduce((a, b) => a + b, 0); const heads = c.heads.size || 1; return { cls: c.cls, players: c.heads.size, points: pts, perHead: Math.round(pts / heads), species: c.species.size }; })
        .filter(c => c.players > 0).sort((a, b) => (b.perHead - a.perHead) || (b.species - a.species)).slice(0, 30);
      // Raid-Finder dieser Woche
      const raid = (cfg.raid || url.searchParams.get('raid') || '').slice(0, 80);
      let raidFinders = [];
      if (raid) {
        const rf = (await env.DB.prepare('SELECT name, cls, MIN(created) AS t FROM finds WHERE school = ? AND sci = ? AND created >= ? GROUP BY name, cls ORDER BY t LIMIT 20').bind(school, raid, weekStart).all()).results || [];
        raidFinders = rf.map(x => ({ name: x.name || 'Forscher:in', cls: x.cls || '' }));
      }
      return json({ ...cfg, species: tot ? tot.sp : 0, finds: tot ? tot.n : 0, week: weekNew, weekStart, classes, raidFinders });
    }

    if (url.pathname === '/aq/ranking' && req.method === 'GET') {
      if (!env.DB) return json({ players: [], classes: [] });
      const school = url.searchParams.get('school');
      if (!schools.includes(school)) return json({ error: 'Schule unbekannt' }, 403);
      const days = Math.min(RANK_DAYS, Math.max(1, +url.searchParams.get('days') || 7));
      const since = Date.now() - days * 864e5;
      await ensureTable(env.DB);
      // Ein Spieler = gleicher Forschername + gleiche Klasse (auch wenn er mehrere Kennungen hat)
      const key = p => p.name ? p.name + '|' + (p.cls || '') : 'pid:' + p.pid;
      const finds = (await env.DB.prepare(
        `SELECT pid, name, cls, sci, ${PTS} AS pts FROM finds WHERE school = ? AND created >= ? AND pid IS NOT NULL`)
        .bind(school, since).all()).results || [];
      const active = (await env.DB.prepare('SELECT pid, name, cls FROM players WHERE school = ? AND updated >= ?')
        .bind(school, since).all()).results || [];
      // Name/Klasse je Kennung: der zuletzt gesicherte Spielstand gilt
      const who = new Map();
      for (const f of finds) if (!who.has(f.pid)) who.set(f.pid, { name: f.name, cls: f.cls });
      for (const a of active) who.set(a.pid, { name: a.name || (who.get(a.pid) || {}).name, cls: a.cls || (who.get(a.pid) || {}).cls });
      const P = new Map();
      const get = pid => { const w = who.get(pid) || {}; const k = key({ pid, ...w }); if (!P.has(k)) P.set(k, { key: k, pid, pids: [], name: w.name, cls: w.cls, sp: new Map() }); const e = P.get(k); if (!e.pids.includes(pid)) e.pids.push(pid); return e; };
      for (const a of active) get(a.pid);
      for (const f of finds) { const e = get(f.pid); e.sp.set(f.sci, Math.max(e.sp.get(f.sci) || 0, f.pts)); }
      const players = [...P.values()].map(e => ({ key: e.key, pid: e.pid, pids: e.pids, name: e.name, cls: e.cls, species: e.sp.size, points: [...e.sp.values()].reduce((a, b) => a + b, 0), sci: [...e.sp.keys()] }))
        .sort((x, y) => (y.points - x.points) || (y.species - x.species) || String(x.name).localeCompare(String(y.name))).slice(0, 100);
      const cm = new Map();
      for (const p of players) if (p.cls) { const c = cm.get(p.cls) || { cls: p.cls, sp: new Map(), points: 0, players: 0 }; c.players++; c.points += p.points; p.sci.forEach(x => c.sp.set(x, 1)); cm.set(p.cls, c); }
      const classes = [...cm.values()].map(c => ({ cls: c.cls, species: c.sp.size, players: c.players, points: c.points })).sort((x, y) => (y.points - x.points) || (y.players - x.players)).slice(0, 30);
      players.forEach(p => delete p.sci);
      return json({ days, players: players.map(p => ({ ...p, name: p.name || 'Forscher:in' })), classes });
    }


    // ===== Nahrungsnetz-Duell (live per Code) =====
    if (url.pathname.startsWith('/aq/duel')) {
      if (!env.DB || !env.SECRET) return json({ error: 'Server nicht eingerichtet' }, 500);
      await ensureTable(env.DB); await ensureDuel(env.DB);
      const now = Date.now();
      let b = {};
      if (req.method === 'POST') { try { b = JSON.parse(await req.text()); } catch (e) { return json({ error: 'ung\u00fcltig' }, 400); } }
      else b = Object.fromEntries(url.searchParams);
      if (!schools.includes(b.school)) return json({ error: 'Schule unbekannt' }, 403);

      // Duell-Rangliste
      if (url.pathname === '/aq/duel/rank') {
        const since = now - RANK_DAYS * 864e5;
        const rows = (await env.DB.prepare('SELECT a_key, a_name, a_cls, b_key, b_name, b_cls, winner, created FROM duel_results WHERE school = ? AND created > ? ORDER BY created').bind(b.school, since).all()).results || [];
        const P = new Map(), pair = new Map();
        const get = (k, n, c) => { if (!P.has(k)) P.set(k, { key: k, name: n || 'Forscher:in', cls: c, wins: 0, losses: 0, draws: 0 }); return P.get(k); };
        for (const r of rows) {
          const day = new Date(r.created).toISOString().slice(0, 10), pk = [r.a_key, r.b_key].sort().join('#') + day;
          pair.set(pk, (pair.get(pk) || 0) + 1);
          const A = get(r.a_key, r.a_name, r.a_cls), B = get(r.b_key, r.b_name, r.b_cls);
          if (pair.get(pk) > DUEL_PAIR_DAY) continue; // gegen dieselbe Person z\u00e4hlen h\u00f6chstens 3 Duelle am Tag
          if (r.winner === 0) { A.wins++; B.losses++; } else if (r.winner === 1) { B.wins++; A.losses++; } else { A.draws++; B.draws++; }
        }
        const players = [...P.values()].map(p => ({ ...p, points: p.wins * 3 + p.draws, games: p.wins + p.losses + p.draws }))
          .sort((x, y) => (y.points - x.points) || (x.losses - y.losses) || x.name.localeCompare(y.name)).slice(0, 100);
        return json({ players });
      }

      // Wer ist gerade online?
      if (url.pathname === '/aq/duel/online') {
        const rows = (await env.DB.prepare('SELECT pid, name, cls, chr, stage, busy FROM duel_presence WHERE school = ? AND seen > ? ORDER BY name LIMIT 60').bind(b.school, now - 45000).all()).results || [];
        let today = null;
        try { today = ((await env.DB.prepare('SELECT COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day = ?').bind(b.school, berlin(now).day).all()).results[0] || {}).n || 0; } catch (e) {}
        return json({ today, players: rows.filter(r => r.pid !== b.pid).map(r => ({ pid: r.pid, name: r.name || 'Forscher:in', cls: r.cls, char: r.chr || 'wanderer', stage: r.stage || 1, busy: !!r.busy })) });
      }
      // Nutzungsstatistik fuer die Lehrkraft (nur Zahlen, keine Namen); braucht das Secret STATS_KEY
      if (url.pathname === '/aq/duel/stats') {
        if (!env.STATS_KEY || String(b.key || '') !== String(env.STATS_KEY)) return json({ error: 'Schl\u00fcssel falsch oder STATS_KEY nicht eingerichtet' }, 403);
        const q = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
        const one = async (sql, ...a) => ((await q(sql, ...a))[0] || {}).n || 0;
        const d = n => berlin(now - n * 864e5).day, today = d(0);
        const since30 = now - 30 * 864e5;
        const dayOf = ms => berlin(ms).day;
        const perDay = rows => { const m = {}; for (const r of rows) { const k = dayOf(r.created); m[k] = (m[k] || 0) + 1; } return m; };
        return json({
          now: berlin(now), since: ((await q('SELECT MIN(day) AS n FROM traffic WHERE school = ?', b.school))[0] || {}).n || null,
          online: await one('SELECT COUNT(*) AS n FROM duel_presence WHERE school = ? AND seen > ?', b.school, now - 45000),
          today: await one('SELECT COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day = ?', b.school, today),
          week: await one('SELECT COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day >= ?', b.school, d(6)),
          month: await one('SELECT COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day >= ?', b.school, d(29)),
          players: await one('SELECT COUNT(*) AS n FROM players WHERE school = ?', b.school),
          saved30: await one('SELECT COUNT(*) AS n FROM players WHERE school = ? AND updated >= ?', b.school, since30),
          days: await q('SELECT day, COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day >= ? GROUP BY day ORDER BY day', b.school, d(29)),
          hours: await q('SELECT hour, COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day = ? GROUP BY hour', b.school, today),
          heat: await q('SELECT day, hour, COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day >= ? GROUP BY day, hour', b.school, d(27)),
          classes: await q("SELECT cls, COUNT(DISTINCT pid) AS n FROM traffic WHERE school = ? AND day >= ? GROUP BY cls ORDER BY n DESC LIMIT 40", b.school, d(29)),
          finds: perDay(await q('SELECT created FROM finds WHERE school = ? AND created >= ? LIMIT 50000', b.school, since30)),
          duels: perDay(await q('SELECT created FROM duel_results WHERE school = ? AND created >= ? LIMIT 50000', b.school, since30))
        });
      }
      // Ab hier: nur mit g\u00fcltigem Spieler (Forscher-Code)
      if (!/^[a-z0-9]{8,32}$/.test(b.pid || '') || !CODE_RE.test(b.code || '')) return json({ error: 'ung\u00fcltig' }, 400);
      const prow = (await env.DB.prepare('SELECT code_hash, name, cls, data FROM players WHERE pid = ? AND school = ?').bind(b.pid, b.school).all()).results[0];
      if (!prow || !(await codeOK(env, b.pid, b.code, prow))) return json({ error: 'Spielstand noch nicht gespeichert. Bitte kurz warten und nochmal versuchen.' }, 403);

      let XPM = {};
      if (['/aq/duel/new', '/aq/duel/challenge', '/aq/duel/bot', '/aq/duel/join', '/aq/duel/mons'].includes(url.pathname)) { for (const r of ((await env.DB.prepare('SELECT sci, xp FROM mon_xp WHERE pid = ?').bind(b.pid).all()).results || [])) XPM[r.sci] = r.xp; }
      if (url.pathname === '/aq/duel/mons') return json({ mons: XPM });
      const buildTeam2 = () => {
        let d = {}; try { d = JSON.parse(prow.data || '{}'); } catch (e) {}
        const own = d.finds || {}, crowns = (d.learn && d.learn.crown) || {};
        const cg = g => Object.keys(CROWNG).some(k => crowns[k] && CROWNG[k].includes(g));
        const sid = String(b.starter || ''); if (!STARTERS[sid] || d.starter !== sid) return null;
        const st = mkStarter(sid, d.starterXp0 == null ? 0 : (+d.xp || 0) - (+d.starterXp0 || 0), cg(STARTERS[sid].g)), team = [st], seen = new Set([st.sci]);
        const L = Array.isArray(b.team) ? b.team.slice(0, 2) : [];
        for (const t of L) {
          const sci = String(t && t.sci || '').slice(0, 80), q = QBY.get(sci), g = q ? q[2] : String(t && t.g || '');
          if (!sci || seen.has(sci) || EXCLUDE.has(sci) || !own[sci] || g.length !== 1 || !GROUPS2.includes(g)) return null;
          seen.add(sci);
          const r = RARITY[sci] || Math.min(4, Math.max(1, +t.r || 1)), n = Math.min(5, Math.max(1, +(own[sci].n) || 1)), xp0 = XPM[sci] || 0;
          team.push(mkMon(sci, String((q && q[0]) || t.de || sci).slice(0, 60), g, r, n, lvOf(xp0), xp0, cg(g)));
        }
        return team;
      };
      const buildTeam = () => {
        if (b.v2) return buildTeam2();
        let d = {}; try { d = JSON.parse(prow.data || '{}'); } catch (e) {}
        const own = d.finds || {}, extra = d.extra || {};
        if (!Array.isArray(b.team) || b.team.length !== 3) return null;
        const seen = new Set(), team = [];
        for (const t of b.team) {
          const sci = String(t && t.sci || '').slice(0, 80);
          const g = String(t && t.g || '');
          if (!sci || seen.has(sci) || EXCLUDE.has(sci) || g.length !== 1 || !ANIMALS.includes(g)) return null;
          seen.add(sci);
          const r = RARITY[sci] || Math.min(4, Math.max(1, +t.r || 1));
          const n = own[sci] ? Math.min(5, Math.max(1, +(own[sci].n) || 1)) : 0;
          const bonus = n ? Math.min(0.2, 0.1 + 0.02 * (n - 1)) : 0, v = hashVar(sci), T = DT[g];
          const xp0 = XPM[sci] || 0, lv = lvOf(xp0), lm = 1 + 0.06 * (lv - 1);
          const max = Math.round((T.hp * v * (1 + bonus) + 12) * lm), atk = Math.round((T.atk * (2 - v) * (1 + bonus) + 3) * lm);
          team.push({ sci, de: String(t.de || sci).slice(0, 60), g, r, n, bonus: Math.round(bonus * 100), lv, xp0, hp: max, max, atk, spd: T.spd + Math.round((v - 1) * 20) + Math.floor((lv - 1) / 3), cd: 0, st: {} });
        }
        return team;
      };
      const buildCards = () => {
        const L = Array.isArray(b.cards) ? b.cards.slice(0, 3) : [];
        const out = [];
        let d = {}; if (b.v2) { try { d = JSON.parse(prow.data || '{}'); } catch (e) {} }
        const ok = sci => !b.v2 || (d.finds && d.finds[sci]) || (d.learn && d.learn.lc && d.learn.lc[sci]);
        for (const c of L) { const sci = String(c || ''); if (CARDS[sci] && ok(sci) && !out.some(x => x.sci === sci)) out.push({ sci, de: CARDS[sci].de, used: 0 }); }
        return out;
      };
      const gad = (() => { const g = b.gad || {}, o = {}; for (const k of ['boden', 'schulter', 'flug']) o[k] = /^[a-z]{1,12}$/.test(String(g[k] || '')) ? String(g[k]) : 'none'; return o; })();
      const charId = CHARS.includes(String(b.char || '')) && b.char !== 'figur' ? String(b.char) : 'wanderer';
      const stage = Math.min(5, Math.max(1, Math.round(+b.stage || 1)));
      const me = { pid: b.pid, name: prow.name || 'Forscher:in', cls: prow.cls || '', key: (prow.name || b.pid) + '|' + (prow.cls || '') };
      // Lebenszeichen + offene Herausforderungen abholen
      if (url.pathname === '/aq/duel/ping' && req.method === 'POST') {
        // Ort nur, wenn der Spieler es eingeschaltet hat; grob auf ca. 150 m gerastert, kein Verlauf
        let lat = null, lng = null;
        if (env.GEO_PRESENCE === '1' && Number.isFinite(+b.lat) && Number.isFinite(+b.lng) && Math.abs(+b.lat) <= 90 && Math.abs(+b.lng) <= 180) {
          const LA = 0.0015, LO = 0.0022;
          lat = +((Math.floor(+b.lat / LA) + 0.5) * LA).toFixed(5); lng = +((Math.floor(+b.lng / LO) + 0.5) * LO).toFixed(5);
        }
        await env.DB.prepare(`INSERT INTO duel_presence (pid, school, name, cls, chr, stage, busy, seen, lat, lng) VALUES (?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(pid) DO UPDATE SET name = excluded.name, cls = excluded.cls, chr = excluded.chr, stage = excluded.stage, busy = excluded.busy, seen = excluded.seen, lat = excluded.lat, lng = excluded.lng
          WHERE duel_presence.seen < ? OR duel_presence.busy <> excluded.busy OR duel_presence.chr <> excluded.chr OR coalesce(duel_presence.lat, -999) <> coalesce(excluded.lat, -999) OR coalesce(duel_presence.lng, -999) <> coalesce(excluded.lng, -999)`)
          .bind(b.pid, b.school, me.name, me.cls, charId, stage, b.busy ? 1 : 0, now, lat, lng, now - 20000).run();
        try {
          const bt = berlin(now);
          await env.DB.prepare('INSERT OR IGNORE INTO traffic (day, hour, school, pid, cls) VALUES (?,?,?,?,?)').bind(bt.day, bt.hour, b.school, b.pid, me.cls || '').run();
          if (Math.random() < 0.002) await env.DB.prepare('DELETE FROM traffic WHERE day < ?').bind(berlin(now - TRAFFIC_DAYS * 864e5).day).run();
        } catch (e) { /* Statistik darf nie das Spiel stoeren */ }
        const rows = (await env.DB.prepare('SELECT code, data FROM duel_live WHERE school = ? AND target = ? AND updated > ?').bind(b.school, b.pid, now - 120000).all()).results || [];
        const invites = [];
        for (const r of rows) { try { const d = JSON.parse(r.data); if (d.status === 'wait' && d.p[0]) invites.push({ code: r.code, name: d.p[0].name, cls: d.p[0].cls, char: d.p[0].char, stage: d.p[0].stage || 1 }); } catch (e) {} }
        // Wer selbst sichtbar ist, sieht andere sichtbare Spieler der Schule im Umkreis von 3 km
        let near = [];
        if (lat !== null) {
          const nr = (await env.DB.prepare('SELECT pid, name, cls, chr, stage, busy, lat, lng FROM duel_presence WHERE school = ? AND seen > ? AND lat IS NOT NULL AND pid <> ? LIMIT 80').bind(b.school, now - 45000, b.pid).all()).results || [];
          near = nr.filter(r => Math.hypot((r.lat - lat) * 110570, (r.lng - lng) * 111320 * Math.cos(lat * Math.PI / 180)) < 3000)
            .map(r => ({ pid: r.pid, name: r.name || 'Forscher:in', cls: r.cls, char: r.chr || 'wanderer', stage: r.stage || 1, busy: !!r.busy, lat: r.lat, lng: r.lng }));
        }
        return json({ invites, near, geo: env.GEO_PRESENCE === '1' });
      }
      const load = async code => { const r = (await env.DB.prepare('SELECT data, v FROM duel_live WHERE code = ? AND school = ?').bind(code, b.school).all()).results[0]; return r ? { s: JSON.parse(r.data), v: r.v } : null; };
      const store = async (code, s, v) => { const res = await env.DB.prepare('UPDATE duel_live SET data = ?, v = v + 1, updated = ? WHERE code = ? AND v = ?').bind(JSON.stringify(s), now, code, v).run(); return !!(res && res.meta && res.meta.changes); };
      const view = (s, v) => { const me = s.p.findIndex(p => p.pid === b.pid), strip = q => q ? { type: q.type, text: q.text, opts: q.opts, sci: q.sci, about: q.type === 'img' ? '' : q.about, sp: ['img', 'rfact', 'rhab'].includes(q.type) ? null : q.sp } : null;
        return { v, now: Date.now(), target: s.target ? 1 : 0, targetName: s.targetName || '', phase: s.phase || 'ask', q: s.q && me >= 0 ? strip(s.q[me]) : null,
          offers: s.offers && me >= 0 && s.offers[me] ? s.offers[me].map(q => ({ ...strip(q), about: q.about, sci: q.sci, sp: q.sp, from: q.from, sol: q.opts[q.ans] })) : null, code: s.code, status: s.status, turn: s.turn, deadline: s.deadline, you: s.p.findIndex(p => p.pid === b.pid), winner: s.winner, log: s.log.slice(-60), logBase: Math.max(0, s.log.length - 60), ev: s.ev || 0,
        em: s.em || null, bot: s.bot || 0, gain: s.gain && me >= 0 ? s.gain[me] : null, p: s.p.map(p => ({ name: p.name, cls: p.cls, bot: p.bot || 0, char: p.char || 'wanderer', stage: p.stage || 1, tro: p.tro || 0, gad: p.gad || null, act: p.act, ready: s.phase === 'answer' ? s.ans && s.ans[s.p.indexOf(p)] !== null : !!(s.acts && s.acts[s.p.indexOf(p)]), cards: (p.cards || []).map(c => ({ sci: c.sci, de: c.de, used: c.used })), team: p.team.map(t => ({ sci: t.sci, de: t.de, g: t.g, r: t.r, n: t.n, bonus: t.bonus || 0, lv: t.lv || 1, hp: t.hp, max: t.max, atk: t.atk, spd: t.spd, cd: t.cd, st: t.st, mv: t.mv ? t.mv.map(m => ({ n: m.n, d: mDesc(m), cd: m.cd, fx: m.fx || null })) : null, pa: paInfo(t.pa), starter: t.starter || null, stg: t.stg || 0 })) })), v2: s.v2 ? 1 : 0 }; };

      if ((url.pathname === '/aq/duel/new' || url.pathname === '/aq/duel/challenge') && req.method === 'POST') {
        const target = url.pathname === '/aq/duel/challenge' && /^[a-z0-9]{8,32}$/.test(String(b.target || '')) ? String(b.target) : null;
        if (url.pathname === '/aq/duel/challenge' && (!target || target === b.pid)) return json({ error: 'Ziel ung\u00fcltig' }, 400);
        const team = buildTeam(); if (!team) return json({ error: b.v2 ? 'Team ung\u00fcltig: w\u00e4hle deinen Starter und bis zu 2 eigene Funde.' : 'Team ung\u00fcltig: w\u00e4hle 3 verschiedene Tierarten.' }, 400);
        await env.DB.prepare('DELETE FROM duel_live WHERE updated < ?').bind(now - 2 * 3600e3).run();
        for (let i = 0; i < 20; i++) {
          const code = String(1000 + Math.floor(Math.random() * 9000));
          const s = { code, v2: b.v2 ? 1 : 0, school: b.school, target, targetName: target ? String(b.targetName || '').slice(0, 40) : '', status: 'wait', turn: 0, acts: [null, null], deadline: 0, log: [], ev: 0, winner: null, seen: [now, 0],
            p: [{ ...me, team, cards: buildCards(), char: charId, gad, stage, tro: Math.max(0, Math.min(99999, +b.tro || 0)), act: 0 }] };
          try { await env.DB.prepare('INSERT INTO duel_live (code, school, data, v, updated, target) VALUES (?,?,?,0,?,?)').bind(code, b.school, JSON.stringify(s), now, target).run(); return json(view(s, 0)); } catch (e) { /* Code belegt */ }
        }
        return json({ error: 'Gerade sind zu viele Duelle offen.' }, 503);
      }

      // Training gegen einen Bot
      if (url.pathname === '/aq/duel/bot' && req.method === 'POST') {
        const team = buildTeam(); if (!team) return json({ error: b.v2 ? 'Team ung\u00fcltig: w\u00e4hle deinen Starter und bis zu 2 eigene Funde.' : 'Team ung\u00fcltig: w\u00e4hle 3 verschiedene Tierarten.' }, 400);
        const lv = Math.min(3, Math.max(1, Math.round(+b.level || 1)));
        const pref = new Set(Array.isArray(b.pref) ? b.pref.slice(0, 80).map(String) : []);
        let pool = QDATA.filter(q => (b.v2 ? GROUPS2 : ANIMALS).includes(q[2]) && !EXCLUDE.has(q[1])); const pp = pool.filter(q => pref.has(q[1]) && !team.some(t => t.sci === q[1])); if (pp.length >= 3 && Math.random() < 0.85) pool = pp;
        const bt = [], used = new Set(team.map(t => t.sci));
        while (bt.length < (b.v2 ? team.length : 3) && pool.length) { const q = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]; if (used.has(q[1])) continue;
          if (b.v2) { bt.push(mkMon(q[1], q[0], q[2], RARITY[q[1]] || 1, 0, [1, 3, 5][lv - 1], 0, false, [0.85, 1, 1.12][lv - 1])); continue; }
          const r = RARITY[q[1]] || 1, v = hashVar(q[1]), T = DT[q[2]], k = [0.85, 1, 1.12][lv - 1];
          const max = Math.round((T.hp * v + 12) * k), atk = Math.round((T.atk * (2 - v) + 3) * k);
          bt.push({ sci: q[1], de: q[0], g: q[2], r, n: 0, bonus: 0, lv: [1, 3, 5][lv - 1], hp: max, max, atk, spd: T.spd + Math.round((v - 1) * 20), cd: 0, st: {} }); }
        // Forscherreise: feste Gegner (wildes Tier / Ranger), sonst wie bisher
        const foe = b.v2 && Array.isArray(b.foe) ? b.foe.slice(0, 3).map(x => QDATA.find(q => q[1] === String(x))).filter(q => q && GROUPS2.includes(q[2]) && !EXCLUDE.has(q[1])) : [];
        if (foe.length) { bt.length = 0; for (const q of foe) bt.push(mkMon(q[1], q[0], q[2], RARITY[q[1]] || 1, 0, [1, 3, 5][lv - 1], 0, false, [0.85, 1, 1.12][lv - 1])); }
        const ck = Object.keys(CARDS), bc = [];
        while (bc.length < Math.min(foe.length ? lv - 1 : 2, lv)) { const sci = ck[Math.floor(Math.random() * ck.length)]; if (!bc.some(c => c.sci === sci)) bc.push({ sci, de: CARDS[sci].de, used: 0 }); }
        const BN = ['Spatz-Bot', 'Fuchs-Bot', 'Uhu-Bot'], bch = ['wanderer', 'vogel', 'botanik', 'insekt', 'foto'];
        for (let i = 0; i < 20; i++) {
          const code = String(1000 + Math.floor(Math.random() * 9000));
          const s = { code, v2: b.v2 ? 1 : 0, school: b.school, bot: lv, status: 'fight', turn: 1, acts: [null, null], deadline: 0, log: [], ev: 0, winner: null, seen: [now, now],
            p: [{ ...me, team, cards: buildCards(), char: charId, gad, stage, tro: Math.max(0, Math.min(99999, +b.tro || 0)), act: 0 },
                { pid: 'bot', name: foe.length && b.foeName ? String(b.foeName).slice(0, 30) : BN[lv - 1], cls: '', key: 'bot', bot: lv, team: bt, cards: bc, char: bch[Math.floor(Math.random() * bch.length)], stage: lv + 1, tro: [20, 120, 300][lv - 1], act: 0 }] };
          s.log.push({ t: 'start', a: team[0].de, b: bt[0].de }); (s.v2 ? startMove : startAsk)(s, now);
          try { await env.DB.prepare('INSERT INTO duel_live (code, school, data, v, updated, target) VALUES (?,?,?,0,?,?)').bind(code, b.school, JSON.stringify(s), now, null).run(); return json(view(s, 0)); } catch (e) { /* Code belegt */ }
        }
        return json({ error: 'Gerade sind zu viele Duelle offen.' }, 503);
      }

      const code = String(b.duel || '');
      if (!/^\d{4}$/.test(code)) return json({ error: 'Code ung\u00fcltig' }, 400);
      for (let attempt = 0; attempt < 4; attempt++) {
        const L = await load(code); if (!L) return json({ error: 'Kein Duell mit diesem Code gefunden.' }, 404);
        const s = L.s; let changed = false;
        let i = s.p.findIndex(p => p.pid === b.pid);
        if (url.pathname === '/aq/duel/join' && req.method === 'POST' && i < 0) {
          if (s.status !== 'wait' || s.p.length >= 2) return json({ error: s.status === 'declined' ? 'Diese Herausforderung wurde abgelehnt.' : 'Dieses Duell l\u00e4uft schon.' }, 409);
          if (s.target && s.target !== b.pid) return json({ error: 'Diese Herausforderung ist f\u00fcr jemand anderen.' }, 403);
          if (!!s.v2 !== !!b.v2) return json({ error: 'Eine von euch beiden hat eine alte App-Version. Bitte beide die App neu laden.' }, 409);
          const team = buildTeam(); if (!team) return json({ error: b.v2 ? 'Team ung\u00fcltig: w\u00e4hle deinen Starter und bis zu 2 eigene Funde.' : 'Team ung\u00fcltig: w\u00e4hle 3 verschiedene Tierarten.' }, 400);
          s.p.push({ ...me, team, cards: buildCards(), char: charId, gad, stage, tro: Math.max(0, Math.min(99999, +b.tro || 0)), act: 0 }); s.status = 'fight'; s.turn = 1; s.deadline = now + TURN_MS; s.seen[1] = now;
          s.log.push({ t: 'start', a: s.p[0].team[0].de, b: team[0].de }); (s.v2 ? startMove : startAsk)(s, now); changed = true; i = 1;
        }
        if (url.pathname === '/aq/duel/decline' && req.method === 'POST' && i < 0) {
          if (s.status !== 'wait' || s.target !== b.pid) return json({ ok: true });
          s.status = 'declined'; s.log.push({ t: 'declined', by: me.name });
          await store(code, s, L.v); return json({ ok: true, status: 'declined' });
        }
        if (i < 0) return json({ error: 'Du bist nicht in diesem Duell.' }, 403);
        if (s.seen[i] !== now) { s.seen[i] = now; changed = changed || (now - (s.lastSeenWrite || 0) > 5000); s.lastSeenWrite = now; }
        if (url.pathname === '/aq/duel/act' && req.method === 'POST' && (b.act || {}).t === 'emote' && s.status !== 'wait') {
          const e = String(b.act.e || '').slice(0, 8); s.em = s.em || [null, null];
          if (e && now - ((s.em[i] && s.em[i].t) || 0) > 1500) { s.em[i] = { e, t: now }; changed = true; }
        }
        if (url.pathname === '/aq/duel/act' && req.method === 'POST' && s.status === 'fight' && +b.turn === s.turn) {
          const a = b.act || {}, num = (x, d) => Number.isInteger(+x) ? +x : d;
          if (s.phase === 'move' && !s.acts[i]) {
            const P = s.p[i];
            if (a.t === 'atk') { s.acts[i] = { t: 'atk', m: num(a.m, 0) === 1 ? 1 : 0 }; changed = true; }
            else if (a.t === 'swap' && P.team[num(a.i, -1)] && P.team[num(a.i, -1)].hp > 0 && num(a.i, -1) !== P.act) { s.acts[i] = { t: 'swap', i: num(a.i, -1) }; changed = true; }
            else if (a.t === 'card' && (P.cards || [])[num(a.i, -1)] && !P.cards[num(a.i, -1)].used) { s.acts[i] = { t: 'card', i: num(a.i, -1) }; changed = true; }
          } else if (s.phase === 'ask' && a.t === 'ask' && !s.acts[i]) {
            const card = num(a.card, -1), C = s.p[i].cards || [];
            s.acts[i] = { pick: Math.min(2, Math.max(0, num(a.pick, 0))), card: C[card] && !C[card].used ? card : -1, swap: num(a.swap, -1) }; changed = true;
          } else if (s.phase === 'answer' && a.t === 'answer' && s.ans[i] === null) { s.ans[i] = Math.min(3, Math.max(-1, num(a.ans, -1))); changed = true; }
        }
        if (url.pathname === '/aq/duel/leave' && req.method === 'POST' && s.status !== 'end') {
          if (s.status === 'wait') { await env.DB.prepare('DELETE FROM duel_live WHERE code = ?').bind(code).run(); return json({ ok: true }); }
          finish(s, 1 - i, 'aufgegeben'); changed = true;
        }
        // Der Bot denkt kurz nach und handelt dann
        if (s.bot && s.status === 'fight') {
          s.seen[1] = now; const lv = s.bot, B = s.p[1];
          const el = now - (s.deadline - (s.phase === 'answer' ? TURN_ANSWER : s.phase === 'move' ? TURN_MOVE : TURN_ASK));
          if (s.phase === 'move' && !s.acts[1] && el > 1500) { s.acts[1] = botMove(s); changed = true; }
          else if (s.phase === 'ask' && !s.acts[1] && el > 1800) {
            const a = B.team[B.act]; let card = -1;
            const free = (B.cards || []).map((c, k) => ({ c, k })).filter(x => !x.c.used);
            if (free.length && Math.random() < 0.25 * lv) { const x = free[0]; const heal = ['heal', 'nectar', 'regen'].includes(CARDS[x.c.sci].fx); if (!heal || a.hp < a.max * 0.6) card = x.k; }
            s.acts[1] = { pick: Math.floor(Math.random() * 3), card, swap: -1 }; changed = true;
          } else if (s.phase === 'answer' && s.ans[1] === null && el > 2500 + (s.turn * 997 % 3000)) {
            const q = s.q[1], ok = Math.random() < [0.45, 0.65, 0.85][lv - 1];
            s.ans[1] = ok || !q ? (q ? q.ans : 0) : [0, 1, 2, 3].filter(x => x !== q.ans && x < q.opts.length)[Math.floor(Math.random() * Math.max(1, q.opts.length - 1))] ?? 0; changed = true;
          }
        }
        // Zeit abgelaufen oder Gegner weg
        if (s.status === 'fight') {
          const other = 1 - i;
          if (s.seen[other] && now - s.seen[other] > GONE_MS) { finish(s, i, 'Verbindung verloren'); changed = true; }
          else if (now > s.deadline) {
            if (s.phase === 'move') { for (const k of [0, 1]) if (!s.acts[k]) s.acts[k] = { t: 'atk', m: 0, auto: 1 }; }
            else if (s.phase === 'ask') { for (const k of [0, 1]) if (!s.acts[k]) s.acts[k] = { pick: Math.floor(Math.random() * 3), card: -1, swap: -1, auto: 1 }; }
            else for (const k of [0, 1]) if (s.ans[k] === null) s.ans[k] = -1;
            changed = true;
          }
        }
        if (s.status === 'fight' && s.phase === 'move' && s.acts[0] && s.acts[1]) { resolveMove(s, now); changed = true; }
        if (s.status === 'fight' && s.phase === 'ask' && s.acts[0] && s.acts[1]) { resolveAsk(s, now); changed = true; }
        if (s.status === 'fight' && s.phase === 'answer' && s.ans[0] !== null && s.ans[1] !== null) { resolveAnswer(s, now); changed = true; }
        if (!changed) return json(view(s, L.v));
        if (await store(code, s, L.v)) {
          if (s.status === 'end' && !s.saved) {
            s.saved = 1; awardXP(s); if (s.bot) { s.em = [null, { e: s.winner === 1 ? '\ud83d\ude0e' : '\ud83e\udd1d', t: now }]; } await store(code, s, L.v + 1);
            if (!s.bot) await env.DB.prepare('INSERT INTO duel_results (school, a_key, a_name, a_cls, b_key, b_name, b_cls, winner, created) VALUES (?,?,?,?,?,?,?,?,?)')
              .bind(b.school, s.p[0].key, s.p[0].name, s.p[0].cls, s.p[1] ? s.p[1].key : '', s.p[1] ? s.p[1].name : '', s.p[1] ? s.p[1].cls : '', s.winner, now).run();
            for (const [k, P] of s.p.entries()) { if (P.bot || !/^[a-z0-9]{8,32}$/.test(P.pid || '')) continue; for (const x of (s.gain[k] || [])) if (x.g > 0) await env.DB.prepare('INSERT INTO mon_xp (pid, sci, xp) VALUES (?,?,?) ON CONFLICT(pid, sci) DO UPDATE SET xp = xp + ?').bind(P.pid, x.sci, x.g, x.g).run(); }
            return json(view(s, L.v + 2));
          }
          return json(view(s, L.v + 1));
        }
      }
      return json({ error: 'Bitte nochmal versuchen.' }, 409);
    }

    return new Response('Nicht erlaubt', { status: 404, headers: cors });
  },
};
