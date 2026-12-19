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
// Seltenheit legt der Server fest (nicht das Handy): Arten aus dem ArtenDex mit Stufe 2\u20134, alle anderen Stufe 1
const RARITY = {"Fringilla coelebs":2,"Troglodytes troglodytes":2,"Psittacula krameri":2,"Dendrocopos major":2,"Picus viridis":2,"Buteo buteo":2,"Ardea cinerea":2,"Apus apus":2,"Falco tinnunculus":3,"Strix aluco":3,"Alcedo atthis":3,"Dryocopus martius":3,"Falco peregrinus":4,"Aglais io":2,"Aglais urticae":2,"Gonepteryx rhamni":2,"Chrysoperla carnea":2,"Aeshna cyanea":2,"Macroglossum stellatarum":3,"Lucanus cervus":4,"Zoropsis spinimana":2,"Argiope bruennichi":3,"Ficaria verna":2,"Anemone nemorosa":2,"Cardamine pratensis":2,"Allium ursinum":2,"Arum maculatum":3,"Ophrys apifera":4,"Amanita muscaria":2,"Coprinus comatus":2,"Auricularia auricula-judae":2,"Fuligo septica":2,"Flammulina velutipes":3,"Erinaceus europaeus":2,"Talpa europaea":2,"Vulpes vulpes":3,"Pipistrellus pipistrellus":3,"Bufo bufo":2,"Rana temporaria":2,"Ichthyosaura alpestris":3,"Lacerta agilis":4,"Helix pomatia":2,"Ardea alba":2,"Cygnus atratus":3,"Prunella modularis":2,"Myocastor coypus":2,"Lissotriton vulgaris":2,"Typhaeus typhoeus":3,"Viscum album":2,"Ganoderma adspersum":2};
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
const QDATA = [["Amsel", "Turdus merula", "B", "Rasen, Hecken", "Nur das M\u00e4nnchen ist schwarz mit gelbem Schnabel, das Weibchen ist braun."], ["Kohlmeise", "Parus major", "B", "B\u00e4ume, Nistk\u00e4sten", "Sie kann \u00fcber 40 verschiedene Rufe und Gesangsstrophen."], ["Blaumeise", "Cyanistes caeruleus", "B", "B\u00e4ume, Futterstellen", "Sie turnt oft kopf\u00fcber an d\u00fcnnen Zweigen."], ["Rotkehlchen", "Erithacus rubecula", "B", "Geb\u00fcsch, Laub", "Rotkehlchen singen auch im Winter, um ihr Revier zu verteidigen."], ["Haussperling", "Passer domesticus", "B", "Geb\u00e4ude, Schulhof", "Spatzen nehmen gern Staubb\u00e4der, um Federparasiten loszuwerden."], ["Ringeltaube", "Columba palumbus", "B", "B\u00e4ume, Wiesen", "Sie ist die gr\u00f6\u00dfte Taube Europas und hat einen wei\u00dfen Halsfleck."], ["Rabenkr\u00e4he", "Corvus corone", "B", "Wiesen, Sportplatz", "Kr\u00e4hen k\u00f6nnen Gesichter von Menschen wiedererkennen."], ["Elster", "Pica pica", "B", "B\u00e4ume, Rasen", "Elstern erkennen sich selbst im Spiegel."], ["Buchfink", "Fringilla coelebs", "B", "B\u00e4ume, Parks", "Sein Gesang endet mit einem typischen Schn\u00f6rkel."], ["Zaunk\u00f6nig", "Troglodytes troglodytes", "B", "Dichtes Geb\u00fcsch", "Einer der kleinsten V\u00f6gel Europas, aber sehr laut."], ["Halsbandsittich", "Psittacula krameri", "B", "Parks, hohe B\u00e4ume", "Diese Papageien leben wild am Rhein, z. B. in D\u00fcsseldorf und K\u00f6ln."], ["Buntspecht", "Dendrocopos major", "B", "Alte B\u00e4ume", "Er trommelt bis zu 20-mal pro Sekunde gegen Holz."], ["Gr\u00fcnspecht", "Picus viridis", "B", "Rasen, Streuobstwiesen", "Er sucht am Boden nach Ameisen, seiner Lieblingsnahrung."], ["M\u00e4usebussard", "Buteo buteo", "B", "Felder, Zaunpf\u00e4hle", "Er sitzt oft lange auf Pf\u00e4hlen und wartet auf M\u00e4use."], ["Graureiher", "Ardea cinerea", "B", "Teiche, Felder", "Er steht oft minutenlang reglos und lauert auf Beute."], ["Mauersegler", "Apus apus", "B", "Himmel \u00fcber Geb\u00e4uden", "Mauersegler schlafen sogar im Flug."], ["Turmfalke", "Falco tinnunculus", "B", "Kircht\u00fcrme, Felder", "Er kann im \u201eR\u00fcttelflug\u201c an einer Stelle in der Luft stehen."], ["Waldkauz", "Strix aluco", "B", "Alte B\u00e4ume, nachts", "Das bekannte \u201eHuhu-huhuhu\u201c stammt meist vom M\u00e4nnchen."], ["Eisvogel", "Alcedo atthis", "B", "Klare B\u00e4che, Teiche", "Er st\u00fcrzt sich kopf\u00fcber ins Wasser, um Fische zu fangen."], ["Schwarzspecht", "Dryocopus martius", "B", "W\u00e4lder mit alten Buchen", "Der gr\u00f6\u00dfte Specht Europas, so gro\u00df wie eine Kr\u00e4he."], ["Wanderfalke", "Falco peregrinus", "B", "Hohe Geb\u00e4ude, Br\u00fccken", "Im Sturzflug ist er eines der schnellsten Tiere der Welt."], ["Siebenpunkt-Marienk\u00e4fer", "Coccinella septempunctata", "I", "Wiesen, Brennnesseln", "Eine Larve frisst Hunderte Blattl\u00e4use."], ["Asiatischer Marienk\u00e4fer", "Harmonia axyridis", "I", "Fenster, Hausw\u00e4nde", "Er wurde eingeschleppt und hat sehr unterschiedliche Muster."], ["Westliche Honigbiene", "Apis mellifera", "I", "Bl\u00fcten", "Bienen zeigen sich mit einem Schw\u00e4nzeltanz, wo es Futter gibt."], ["Dunkle Erdhummel", "Bombus terrestris", "I", "Bl\u00fcten, B\u00f6schungen", "Hummeln fliegen schon bei k\u00fchlen Temperaturen."], ["Gemeine Feuerwanze", "Pyrrhocoris apterus", "I", "Am Fu\u00df von Linden", "Sie sitzen oft in gro\u00dfen Gruppen an Baumst\u00e4mmen."], ["Hain-Schwebfliege", "Episyrphus balteatus", "I", "Bl\u00fcten", "Sie sieht aus wie eine Wespe, ist aber harmlos."], ["Tagpfauenauge", "Aglais io", "I", "Brennnesseln, Bl\u00fcten", "Die Augenflecken auf den Fl\u00fcgeln erschrecken Fressfeinde."], ["Kleiner Fuchs", "Aglais urticae", "I", "Brennnesseln, Bl\u00fcten", "Seine Raupen leben auf Brennnesseln."], ["Zitronenfalter", "Gonepteryx rhamni", "I", "Waldr\u00e4nder, G\u00e4rten", "Er \u00fcberwintert ungesch\u00fctzt im Freien und kann einfrieren, ohne zu sterben."], ["Gemeine Florfliege", "Chrysoperla carnea", "I", "Pflanzen, im Winter in Geb\u00e4uden", "Ihre Larven hei\u00dfen \u201eBlattlausl\u00f6wen\u201c."], ["Blaugr\u00fcne Mosaikjungfer", "Aeshna cyanea", "I", "Teiche, Waldwege", "Libellen k\u00f6nnen in alle Richtungen fliegen, auch r\u00fcckw\u00e4rts."], ["Taubenschw\u00e4nzchen", "Macroglossum stellatarum", "I", "Bl\u00fcten, Balkonk\u00e4sten", "Ein Schmetterling, der wie ein Kolibri vor Bl\u00fcten schwebt."], ["Hirschk\u00e4fer", "Lucanus cervus", "I", "Alte Eichen, abends", "Die Larven leben bis zu f\u00fcnf Jahre im Totholz."], ["Nosferatu-Spinne", "Zoropsis spinimana", "S", "Hausw\u00e4nde, Keller, Wohnungen", "Sie stammt aus dem Mittelmeerraum und breitet sich seit einigen Jahren in Deutschland aus. Sie baut kein Fangnetz, sondern jagt umherlaufend."], ["Gartenkreuzspinne", "Araneus diadematus", "S", "Hecken, Z\u00e4une", "Auf dem R\u00fccken tr\u00e4gt sie ein helles Kreuz aus Punkten."], ["Kellerassel", "Porcellio scaber", "S", "Unter Steinen, Totholz", "Asseln sind keine Insekten, sondern mit Krebsen verwandt."], ["Wespenspinne", "Argiope bruennichi", "S", "Hohe Wiesen", "Ihr Netz hat oft ein auff\u00e4lliges Zickzackband."], ["G\u00e4nsebl\u00fcmchen", "Bellis perennis", "P", "Rasen", "Es bl\u00fcht fast das ganze Jahr, sogar im Winter."], ["L\u00f6wenzahn", "Taraxacum officinale", "P", "Wiesen, Pflasterritzen", "Eine \u201ePusteblume\u201c besteht aus \u00fcber 100 Fr\u00fcchten mit Flugschirm."], ["Gro\u00dfe Brennnessel", "Urtica dioica", "P", "Wegr\u00e4nder", "Futterpflanze f\u00fcr \u00fcber 40 Schmetterlingsarten."], ["Spitzwegerich", "Plantago lanceolata", "P", "Wiesen, Wege", "Der Saft der Bl\u00e4tter lindert Juckreiz bei M\u00fcckenstichen."], ["Stieleiche", "Quercus robur", "P", "Schulhof, Parks", "Eine Eiche kann mehrere Hundert Jahre alt werden."], ["Rotbuche", "Fagus sylvatica", "P", "Wald, Parks", "Ohne den Menschen w\u00e4re Deutschland gro\u00dfteils Buchenwald."], ["Bergahorn", "Acer pseudoplatanus", "P", "Parks, Schulhof", "Seine Fr\u00fcchte drehen sich beim Fallen wie Propeller."], ["Efeu", "Hedera helix", "P", "Mauern, Baumst\u00e4mme", "Er bl\u00fcht erst im Herbst und ist dann wichtiges Insektenfutter."], ["Scharbockskraut", "Ficaria verna", "P", "Feuchte Geb\u00fcsche", "Eine der ersten Fr\u00fchlingsblumen mit gl\u00e4nzend gelben Bl\u00fcten."], ["Buschwindr\u00f6schen", "Anemone nemorosa", "P", "Laubwald", "Es bl\u00fcht, bevor die B\u00e4ume Bl\u00e4tter haben und Schatten werfen."], ["Wiesen-Schaumkraut", "Cardamine pratensis", "P", "Feuchte Wiesen", "Die \u201eSpucke\u201c an den St\u00e4ngeln stammt von Schaumzikaden-Larven."], ["B\u00e4rlauch", "Allium ursinum", "P", "Feuchter Laubwald", "Riecht nach Knoblauch, \u00e4hnelt aber giftigen Pflanzen. Nie ohne Expertin pfl\u00fccken!"], ["Gefleckter Aronstab", "Arum maculatum", "P", "Schattiger Laubwald", "Er lockt Fliegen in eine Kesselfalle zur Best\u00e4ubung. Giftig!"], ["Bienen-Ragwurz", "Ophrys apifera", "P", "Magerrasen, Brachen", "Eine Orchidee, deren Bl\u00fcte wie eine Biene aussieht."], ["Schmetterlings-Tramete", "Trametes versicolor", "F", "Totholz, Baumst\u00fcmpfe", "Die bunten Ringe erinnern an einen Truthahnschwanz."], ["Fliegenpilz", "Amanita muscaria", "F", "Unter Birken", "Giftig! Er lebt in Partnerschaft mit Baumwurzeln."], ["Schopf-Tintling", "Coprinus comatus", "F", "Rasen, Wegr\u00e4nder", "Alte Pilze zerflie\u00dfen zu schwarzer \u201eTinte\u201c."], ["Judasohr", "Auricularia auricula-judae", "F", "Holunder\u00e4ste", "F\u00fchlt sich an wie ein weiches Ohr."], ["Gelbe Lohbl\u00fcte", "Fuligo septica", "F", "Rindenmulch", "Ein Schleimpilz, der langsam \u00fcber den Boden kriechen kann."], ["Samtfu\u00df-R\u00fcbling", "Flammulina velutipes", "F", "Totholz, im Winter", "Ein Winterpilz, der Frost \u00fcbersteht."], ["Eichh\u00f6rnchen", "Sciurus vulgaris", "M", "B\u00e4ume, Parks", "Es vergisst viele seiner Nussverstecke und pflanzt so neue B\u00e4ume."], ["Wildkaninchen", "Oryctolagus cuniculus", "M", "Gr\u00fcnfl\u00e4chen, B\u00f6schungen", "Kaninchen leben in gro\u00dfen unterirdischen Bauen."], ["Igel", "Erinaceus europaeus", "M", "Hecken, Laubhaufen", "Ein Igel hat etwa 6.000 bis 8.000 Stacheln."], ["Maulwurf (H\u00fcgel)", "Talpa europaea", "M", "Rasen, Sportplatz", "H\u00fcgel z\u00e4hlen als Spur. Maulw\u00fcrfe sind fast blind."], ["Rotfuchs", "Vulpes vulpes", "M", "Stadtr\u00e4nder, abends", "F\u00fcchse leben inzwischen auch mitten in St\u00e4dten."], ["Zwergfledermaus", "Pipistrellus pipistrellus", "M", "Laternen, D\u00e4mmerung", "Sie orientiert sich mit Ultraschall-Rufen."], ["Erdkr\u00f6te", "Bufo bufo", "A", "Teiche, feuchte Ecken", "Im Fr\u00fchling wandern Kr\u00f6ten zu ihrem Geburtsgew\u00e4sser zur\u00fcck."], ["Grasfrosch", "Rana temporaria", "A", "Teiche, Wiesen", "Er laicht schon im Februar oder M\u00e4rz."], ["Bergmolch", "Ichthyosaura alpestris", "A", "Teiche, T\u00fcmpel", "Der Bauch ist leuchtend orange und ungefleckt."], ["Zauneidechse", "Lacerta agilis", "A", "Sonnige B\u00f6schungen", "M\u00e4nnchen haben zur Paarungszeit gr\u00fcne Flanken."], ["Hain-Schnirkelschnecke", "Cepaea nemoralis", "W", "Hecken, Wiesen", "Das Geh\u00e4use hat einen dunkelbraunen Rand an der \u00d6ffnung."], ["Weinbergschnecke", "Helix pomatia", "W", "Kalkreiche G\u00e4rten", "Im Winter verschlie\u00dft sie ihr Haus mit einem Kalkdeckel."], ["Silberreiher", "Ardea alba", "B", "Felder, Ufer", "Ganz wei\u00df und fast so gro\u00df wie ein Graureiher. Fr\u00fcher war er in Deutschland eine Seltenheit."], ["Nilgans", "Alopochen aegyptiaca", "B", "Teiche, Parks", "Sie stammt aus Afrika und hat sich bei uns aus Tierhaltungen ausgebreitet."], ["Trauerschwan", "Cygnus atratus", "B", "Parkteiche", "Ein schwarzer Schwan aus Australien, bei uns meist aus Haltungen entflogen."], ["Heckenbraunelle", "Prunella modularis", "B", "Hecken, Geb\u00fcsch", "Sieht aus wie ein Spatz, hat aber einen d\u00fcnnen Insektenfresser-Schnabel."], ["Nutria", "Myocastor coypus", "M", "Ufer, Parkteiche", "Stammt aus S\u00fcdamerika. Man erkennt sie an den orangefarbenen Nagez\u00e4hnen."], ["Teichmolch", "Lissotriton vulgaris", "A", "Teiche, feuchte Verstecke", "Unser h\u00e4ufigster Molch. Den Winter verbringt er versteckt an Land."], ["Stierk\u00e4fer", "Typhaeus typhoeus", "I", "Sandige Wege, Heide", "Das M\u00e4nnchen tr\u00e4gt drei nach vorn gerichtete H\u00f6rner."], ["Gro\u00dfer Frostspanner", "Erannis defoliaria", "I", "Laubb\u00e4ume, Laternen", "Ein Nachtfalter des Winters. Die Weibchen haben keine Fl\u00fcgel."], ["Kleiner Frostspanner", "Operophtera brumata", "I", "Laubb\u00e4ume, Laternen", "Die flugunf\u00e4higen Weibchen klettern zur Eiablage die St\u00e4mme hoch."], ["Achateule", "Phlogophora meticulosa", "I", "G\u00e4rten, Hausw\u00e4nde", "Ein Nachtfalter, der in Ruhe wie ein welkes Blatt aussieht."], ["Platanen-Netzwanze", "Corythucha ciliata", "I", "Unter Platanenrinde", "Winzige Wanze mit Fl\u00fcgeln wie feine Spitze."], ["Gro\u00dfe Zitterspinne", "Pholcus phalangioides", "S", "Zimmerecken, Keller", "Bei St\u00f6rung l\u00e4sst sie sich mitsamt Netz schnell zittern."], ["Br\u00fcckenkreuzspinne", "Larinioides sclopetarius", "S", "Gel\u00e4nder, Br\u00fccken", "Sie baut gern an Lampen und Gel\u00e4ndern, wo viele Insekten fliegen."], ["Gemeine Streifenassel", "Philoscia muscorum", "S", "Laub, Moos", "Eine flinke Assel mit dunklem Streifen auf dem R\u00fccken."], ["Gefleckte Weinbergschnecke", "Cornu aspersum", "W", "G\u00e4rten, Mauern", "Kleiner als die Weinbergschnecke, mit braun gemustertem Haus."], ["Laubholz-Mistel", "Viscum album", "P", "Kronen von Pappeln und Obstb\u00e4umen", "Sie zapft als Halbschmarotzer B\u00e4ume an. V\u00f6gel verbreiten ihre klebrigen Samen."], ["Glimmer-Tintling", "Coprinellus micaceus", "F", "Baumst\u00fcmpfe", "Junge H\u00fcte glitzern wie mit Glimmer bestreut."], ["Wulstiger Lackporling", "Ganoderma adspersum", "F", "St\u00e4mme alter B\u00e4ume", "Er w\u00e4chst \u00fcber viele Jahre am Stamm weiter."], ["Striegeliger Schichtpilz", "Stereum hirsutum", "F", "Totholz", "Bildet gelb-orange, behaarte Konsolen."], ["Gew\u00f6hnliche Gelbflechte", "Xanthoria parietina", "F", "Baumrinde, Mauern", "Flechten sind eine Partnerschaft aus Pilz und Alge."]];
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
  s.gain = s.p.map((P, k) => P.bot ? [] : P.team.map(t => {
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
let duelReady = false;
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
      const ck = new Request('https://cache.artenquest/snd1/' + encodeURIComponent(sci));
      const hit = await caches.default.match(ck); if (hit) return new Response(hit.body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
      const H = { 'Accept-Language': 'de' }; if (env.OBS_TOKEN) H['Authorization'] = 'Bearer ' + env.OBS_TOKEN;
      let list = [];
      try {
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
      const out = { sounds: list.slice(0, 6).map(x => ({ src: url.origin + '/sndf?u=' + encodeURIComponent(x.u), page: x.page })) };
      const body = JSON.stringify(out);
      await caches.default.put(ck, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + (list.length ? 604800 : 86400) } }));
      return new Response(body, { headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    }
    if (url.pathname === '/sndf' && req.method === 'GET') {
      const u = String(url.searchParams.get('u') || '');
      if (!/^https:\/\/observation\.org\/media\/sound\/[\w\-\.\/]+\.(mp3|wav|m4a|ogg)$/i.test(u)) return new Response('Nicht erlaubt', { status: 400, headers: cors });
      const ck = new Request('https://cache.artenquest/sndf/' + encodeURIComponent(u));
      const hit = await caches.default.match(ck); if (hit) return hit;
      const r = await fetch(u);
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
      const name = NAME_RE.test(b.name || '') ? b.name : null;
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
      const row = (await env.DB.prepare('SELECT code_hash FROM players WHERE pid = ?').bind(b.pid).all()).results[0];
      if (row && row.code_hash !== hash) return json({ error: 'Code passt nicht' }, 403);
      const name = NAME_RE.test(b.name || '') ? b.name : null;
      const cls = /^[A-Za-z0-9\u00c4\u00d6\u00dc\u00e4\u00f6\u00fc\- ]{1,12}$/.test(String(b.cls || '').trim()) ? String(b.cls).trim().toLowerCase() : null;
      try {
        await env.DB.prepare(`INSERT INTO players (pid, school, code_hash, name, cls, data, updated) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(pid) DO UPDATE SET name = excluded.name, cls = excluded.cls, data = excluded.data, updated = excluded.updated`)
          .bind(b.pid, b.school, hash, name, cls, b.data, Date.now()).run();
      } catch (e) { return json({ error: 'Code schon vergeben' }, 409); }
      return json({ ok: true, saved: Date.now() });
    }

    // Spielstand mit Forscher-Code laden
    if (url.pathname === '/aq/restore' && req.method === 'POST') {
      if (!env.DB || !env.SECRET) return json({ error: 'Server nicht eingerichtet' }, 500);
      let b; try { b = await req.json(); } catch (e) { return json({ error: 'ung\u00fcltig' }, 400); }
      const code = String(b.code || '').trim().toUpperCase().replace(/\s+/g, '').replace(/^([A-Z]+)([2-9A-HJ-NP-Z]{5})$/, '$1-$2');
      if (!schools.includes(b.school) || !CODE_RE.test(code)) return json({ error: 'Code ung\u00fcltig' }, 400);
      await ensureTable(env.DB);
      const row = (await env.DB.prepare('SELECT pid, name, cls, data FROM players WHERE code_hash = ? AND school = ?')
        .bind(await hmac(env.SECRET, 'code|' + code), b.school).all()).results[0];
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
      const me = (await env.DB.prepare('SELECT pid FROM players WHERE code_hash = ? AND school = ?').bind(await hmac(env.SECRET, 'code|' + b.code), b.school).all()).results[0];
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
        return json({ players: rows.filter(r => r.pid !== b.pid).map(r => ({ pid: r.pid, name: r.name || 'Forscher:in', cls: r.cls, char: r.chr || 'wanderer', stage: r.stage || 1, busy: !!r.busy })) });
      }
      // Ab hier: nur mit g\u00fcltigem Spieler (Forscher-Code)
      if (!/^[a-z0-9]{8,32}$/.test(b.pid || '') || !CODE_RE.test(b.code || '')) return json({ error: 'ung\u00fcltig' }, 400);
      const prow = (await env.DB.prepare('SELECT code_hash, name, cls, data FROM players WHERE pid = ? AND school = ?').bind(b.pid, b.school).all()).results[0];
      if (!prow || prow.code_hash !== await hmac(env.SECRET, 'code|' + b.code)) return json({ error: 'Spielstand noch nicht gespeichert. Bitte kurz warten und nochmal versuchen.' }, 403);

      let XPM = {};
      if (['/aq/duel/new', '/aq/duel/challenge', '/aq/duel/bot', '/aq/duel/join', '/aq/duel/mons'].includes(url.pathname)) { for (const r of ((await env.DB.prepare('SELECT sci, xp FROM mon_xp WHERE pid = ?').bind(b.pid).all()).results || [])) XPM[r.sci] = r.xp; }
      if (url.pathname === '/aq/duel/mons') return json({ mons: XPM });
      const buildTeam = () => {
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
        for (const c of L) { const sci = String(c || ''); if (CARDS[sci] && !out.some(x => x.sci === sci)) out.push({ sci, de: CARDS[sci].de, used: 0 }); }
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
        em: s.em || null, bot: s.bot || 0, gain: s.gain && me >= 0 ? s.gain[me] : null, p: s.p.map(p => ({ name: p.name, cls: p.cls, bot: p.bot || 0, char: p.char || 'wanderer', stage: p.stage || 1, tro: p.tro || 0, gad: p.gad || null, act: p.act, ready: s.phase === 'answer' ? s.ans && s.ans[s.p.indexOf(p)] !== null : !!(s.acts && s.acts[s.p.indexOf(p)]), cards: (p.cards || []).map(c => ({ sci: c.sci, de: c.de, used: c.used })), team: p.team.map(t => ({ sci: t.sci, de: t.de, g: t.g, r: t.r, n: t.n, bonus: t.bonus || 0, lv: t.lv || 1, hp: t.hp, max: t.max, atk: t.atk, spd: t.spd, cd: t.cd, st: t.st })) })) }; };

      if ((url.pathname === '/aq/duel/new' || url.pathname === '/aq/duel/challenge') && req.method === 'POST') {
        const target = url.pathname === '/aq/duel/challenge' && /^[a-z0-9]{8,32}$/.test(String(b.target || '')) ? String(b.target) : null;
        if (url.pathname === '/aq/duel/challenge' && (!target || target === b.pid)) return json({ error: 'Ziel ung\u00fcltig' }, 400);
        const team = buildTeam(); if (!team) return json({ error: 'Team ung\u00fcltig: w\u00e4hle 3 verschiedene Tierarten.' }, 400);
        await env.DB.prepare('DELETE FROM duel_live WHERE updated < ?').bind(now - 2 * 3600e3).run();
        for (let i = 0; i < 20; i++) {
          const code = String(1000 + Math.floor(Math.random() * 9000));
          const s = { code, school: b.school, target, targetName: target ? String(b.targetName || '').slice(0, 40) : '', status: 'wait', turn: 0, acts: [null, null], deadline: 0, log: [], ev: 0, winner: null, seen: [now, 0],
            p: [{ ...me, team, cards: buildCards(), char: charId, gad, stage, tro: Math.max(0, Math.min(99999, +b.tro || 0)), act: 0 }] };
          try { await env.DB.prepare('INSERT INTO duel_live (code, school, data, v, updated, target) VALUES (?,?,?,0,?,?)').bind(code, b.school, JSON.stringify(s), now, target).run(); return json(view(s, 0)); } catch (e) { /* Code belegt */ }
        }
        return json({ error: 'Gerade sind zu viele Duelle offen.' }, 503);
      }

      // Training gegen einen Bot
      if (url.pathname === '/aq/duel/bot' && req.method === 'POST') {
        const team = buildTeam(); if (!team) return json({ error: 'Team ung\u00fcltig: w\u00e4hle 3 verschiedene Tierarten.' }, 400);
        const lv = Math.min(3, Math.max(1, Math.round(+b.level || 1)));
        const pref = new Set(Array.isArray(b.pref) ? b.pref.slice(0, 80).map(String) : []);
        let pool = QDATA.filter(q => ANIMALS.includes(q[2]) && !EXCLUDE.has(q[1])); const pp = pool.filter(q => pref.has(q[1]) && !team.some(t => t.sci === q[1])); if (pp.length >= 3 && Math.random() < 0.85) pool = pp;
        const bt = [], used = new Set(team.map(t => t.sci));
        while (bt.length < 3 && pool.length) { const q = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]; if (used.has(q[1])) continue;
          const r = RARITY[q[1]] || 1, v = hashVar(q[1]), T = DT[q[2]], k = [0.85, 1, 1.12][lv - 1];
          const max = Math.round((T.hp * v + 12) * k), atk = Math.round((T.atk * (2 - v) + 3) * k);
          bt.push({ sci: q[1], de: q[0], g: q[2], r, n: 0, bonus: 0, lv: [1, 3, 5][lv - 1], hp: max, max, atk, spd: T.spd + Math.round((v - 1) * 20), cd: 0, st: {} }); }
        const ck = Object.keys(CARDS), bc = [];
        while (bc.length < Math.min(2, lv)) { const sci = ck[Math.floor(Math.random() * ck.length)]; if (!bc.some(c => c.sci === sci)) bc.push({ sci, de: CARDS[sci].de, used: 0 }); }
        const BN = ['Spatz-Bot', 'Fuchs-Bot', 'Uhu-Bot'], bch = ['wanderer', 'vogel', 'botanik', 'insekt', 'foto'];
        for (let i = 0; i < 20; i++) {
          const code = String(1000 + Math.floor(Math.random() * 9000));
          const s = { code, school: b.school, bot: lv, status: 'fight', turn: 1, acts: [null, null], deadline: 0, log: [], ev: 0, winner: null, seen: [now, now],
            p: [{ ...me, team, cards: buildCards(), char: charId, gad, stage, tro: Math.max(0, Math.min(99999, +b.tro || 0)), act: 0 },
                { pid: 'bot', name: BN[lv - 1], cls: '', key: 'bot', bot: lv, team: bt, cards: bc, char: bch[Math.floor(Math.random() * bch.length)], stage: lv + 1, tro: [20, 120, 300][lv - 1], act: 0 }] };
          s.log.push({ t: 'start', a: team[0].de, b: bt[0].de }); startAsk(s, now);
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
          const team = buildTeam(); if (!team) return json({ error: 'Team ung\u00fcltig: w\u00e4hle 3 verschiedene Tierarten.' }, 400);
          s.p.push({ ...me, team, cards: buildCards(), char: charId, gad, stage, tro: Math.max(0, Math.min(99999, +b.tro || 0)), act: 0 }); s.status = 'fight'; s.turn = 1; s.deadline = now + TURN_MS; s.seen[1] = now;
          s.log.push({ t: 'start', a: s.p[0].team[0].de, b: team[0].de }); startAsk(s, now); changed = true; i = 1;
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
          if (s.phase === 'ask' && a.t === 'ask' && !s.acts[i]) {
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
          const el = now - (s.deadline - (s.phase === 'answer' ? TURN_ANSWER : TURN_ASK));
          if (s.phase === 'ask' && !s.acts[1] && el > 1800) {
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
            if (s.phase === 'ask') { for (const k of [0, 1]) if (!s.acts[k]) s.acts[k] = { pick: Math.floor(Math.random() * 3), card: -1, swap: -1, auto: 1 }; }
            else for (const k of [0, 1]) if (s.ans[k] === null) s.ans[k] = -1;
            changed = true;
          }
        }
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
