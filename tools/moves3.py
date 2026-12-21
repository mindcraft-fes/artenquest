# Duell 3: jede Art hat 1 passive Faehigkeit + 2 Attacken (Basis, Spezial).
# Attacken-Werte: p=Staerke, k=Treffer, cd=Pause (Spezial, Standard 3), heal, shell, jump, fast, slow, blind,
# boost, regen=[Runden,Anteil], trap=Chance, poison=Runden, drain=Anteil, leech=Runden (Saugsamen), recoil,
# sure, miss=Fehlchance, vs={Gruppe:Faktor}, clean, fx=Effekt-Video (vid/fx/m-<fx>.mp4)
# Effekte: peck claw bite sting wind dive leaf vine seed spore sun drain water web slime sound tongue swarm
#          shield heal power speed cloud poison thorn
import json, re

# ---------------- Passive Faehigkeiten ----------------
# Schluessel: regenR (Heilung je Runde), thorns (Rueckstoss beim Angreifer), cPoison/cBlind/cSlow (Chance beim Getroffenwerden),
# tough (Schadensfaktor), resist {Gruppe:Faktor}, dodge (Ausweich-Chance), crit (Volltreffer-Chance), first (erster Angriff),
# spd (Tempo), dmgUp, lowShell (Faktor unter 50 % LP), antiTrap, antiBlind, cdDown, sureAll
PDEF = {
 'photo':   ['Photosynthese', 'heilt jede Runde 5 % LP', {'regenR': .05}],
 'dornen':  ['Dornen', 'wer zuschlägt, verliert selbst 6 % LP', {'thorns': .06}],
 'brenn':   ['Brennhaare', 'wer zuschlägt, wird oft vergiftet', {'cPoison': .35}],
 'giftsaft':['Giftsaft', 'wer zuschlägt, wird manchmal vergiftet', {'cPoison': .25}],
 'wurzel':  ['Tiefe Wurzeln', 'kann nicht festgehalten werden, heilt 3 % je Runde', {'antiTrap': 1, 'regenR': .03}],
 'rinde':   ['Dicke Rinde', 'nimmt 18 % weniger Schaden', {'tough': .82}],
 'bitter':  ['Bitterstoffe', 'Insekten und Schnecken machen 35 % weniger Schaden', {'resist': {'I': .65, 'W': .65}}],
 'duft':    ['Duftwolke', 'Angreifer wird manchmal verwirrt', {'cBlind': .25}],
 'klett':   ['Kletterkünstler', 'weicht 15 % der Angriffe aus', {'dodge': .15}],
 'flink':   ['Flinke Flügel', 'schneller und weicht 10 % aus', {'dodge': .10, 'spd': 2}],
 'auge':    ['Adlerauge', 'landet öfter Volltreffer', {'crit': .22}],
 'jagd':    ['Jagdinstinkt', 'erster Angriff im Kampf +40 %', {'first': 1.4}],
 'lautlos': ['Lautloser Flug', 'erster Angriff +30 % und trifft sicher', {'first': 1.3, 'firstSure': 1}],
 'bande':   ['Gemeinsam stark', 'macht 12 % mehr Schaden', {'dmgUp': 1.12}],
 'schlau':  ['Schlaukopf', 'Spezial-Attacke ist 1 Runde früher bereit', {'cdDown': 1}],
 'panzer':  ['Chitinpanzer', 'nimmt 15 % weniger Schaden', {'tough': .85}],
 'warn':    ['Warnfarbe', 'Vögel und Säuger machen 30 % weniger Schaden', {'resist': {'B': .7, 'M': .7}}],
 'stachel': ['Giftstachel', 'wer zuschlägt, wird manchmal vergiftet', {'cPoison': .25}],
 'schwirr': ['Schwirrflug', 'weicht 15 % der Angriffe aus', {'dodge': .15}],
 'pelz':    ['Pelzheizung', 'schneller und nimmt 10 % weniger Schaden', {'spd': 2, 'tough': .9}],
 'tarn':    ['Tarnung', 'der erste gegnerische Angriff geht daneben', {'firstDodge': 1}],
 'lauer':   ['Lauerjäger', 'erster Angriff im Kampf +50 %', {'first': 1.5}],
 'seide':   ['Spinnenseide', 'Festhalten klappt viel öfter', {'trapUp': .25}],
 'assel':   ['Asselpanzer', 'nimmt 20 % weniger Schaden', {'tough': .8}],
 'fell':    ['Dickes Fell', 'nimmt 12 % weniger Schaden', {'tough': .88}],
 'igel':    ['Stachelkleid', 'wer zuschlägt, verliert selbst 8 % LP', {'thorns': .08}],
 'nase':    ['Spürnase', 'Angriffe treffen immer', {'sureAll': 1}],
 'nager':   ['Nagezähne', 'macht 15 % mehr Schaden', {'dmgUp': 1.15}],
 'echo':    ['Echoortung', 'lässt sich nicht verwirren, mehr Volltreffer', {'antiBlind': 1, 'crit': .15}],
 'haut':    ['Giftige Haut', 'wer zuschlägt, wird oft vergiftet', {'cPoison': .3}],
 'feucht':  ['Feuchte Haut', 'heilt jede Runde 4 % LP', {'regenR': .04}],
 'nachw':   ['Nachwachsen', 'heilt jede Runde 6 % LP', {'regenR': .06}],
 'sonne':   ['Sonnenbad', 'schneller, erster Angriff +20 %', {'spd': 2, 'first': 1.2}],
 'schleim': ['Schleimspur', 'wer zuschlägt, wird oft langsamer', {'cSlow': .4}],
 'haus':    ['Schneckenhaus', 'unter halben LP nur halber Schaden', {'lowShell': .5}],
 'sporen':  ['Sporenwolke', 'wer zuschlägt, wird manchmal verwirrt', {'cBlind': .25}],
 'giftpilz':['Giftig', 'wer zuschlägt, wird oft vergiftet', {'cPoison': .3}],
 'zaeh':    ['Zäh', 'nimmt 15 % weniger Schaden', {'tough': .85}],
 'zersetz': ['Zersetzer', 'heilt jede Runde 4 % LP', {'regenR': .04}],
 'schwarm': ['Schwarm', 'mehrfache Treffer sind stärker', {'multiUp': 1.25}],
 'kalt':    ['Frostfest', 'kann nicht vergiftet werden', {'antiPoison': 1}],
}
PG = {'B': 'flink', 'I': 'panzer', 'S': 'lauer', 'P': 'photo', 'F': 'sporen', 'M': 'fell', 'A': 'feucht', 'W': 'schleim'}

def m(n, fx, **k):
    k['fx'] = fx; return [n, k]

# ---------------- Arten ----------------
M = {
# Voegel
'Turdus merula': ('flink', m('Schnabelhieb','peck',p=1), m('Gesangs-Duell','sound',p=.7,slow=2,fast=2)),
'Parus major': ('schlau', m('Meisenpick','peck',p=1), m('Raupenjagd','peck',p=1.3,vs={'I':1.6})),
'Cyanistes caeruleus': ('flink', m('Kopfüber-Pick','peck',p=1), m('Turnkunst','speed',p=.8,jump=1)),
'Erithacus rubecula': ('jagd', m('Revierhieb','peck',p=1), m('Revier-Gesang','sound',p=.5,slow=2,fast=2)),
'Passer domesticus': ('bande', m('Spatzenpick','peck',p=1), m('Spatzenbande','swarm',k=3,p=.45)),
'Columba palumbus': ('flink', m('Flügelklatscher','wind',p=1), m('Klatschflug','wind',p=.7,jump=1)),
'Corvus corone': ('schlau', m('Krähenhieb','peck',p=1), m('Nussknacker-Wurf','seed',p=1.9,miss=.25)),
'Pica pica': ('schlau', m('Elsterhieb','peck',p=1), m('Glitzerklau','drain',p=.9,drain=.6)),
'Fringilla coelebs': ('flink', m('Finkenschlag','peck',p=1), m('Pink-pink-Ruf','sound',shell=1,fast=2)),
'Troglodytes troglodytes': ('tarn', m('Winzlingshieb','peck',p=1), m('Lauter Schmetterer','sound',p=.5,blind=1)),
'Psittacula krameri': ('bande', m('Krummschnabel','bite',p=1), m('Kreischflug','sound',p=1.2,slow=2)),
'Dendrocopos major': ('auge', m('Spechthieb','peck',p=1), m('Trommelwirbel','peck',k=4,p=.38)),
'Picus viridis': ('auge', m('Schnabelhieb','peck',p=1), m('Klebezunge','tongue',p=1.4,sure=1,vs={'I':1.5})),
'Buteo buteo': ('auge', m('Krallengriff','claw',p=1), m('Kreisender Sturzflug','dive',p=1.9,miss=.2,vs={'M':1.5})),
'Ardea cinerea': ('lauer', m('Speerschnabel','peck',p=1.1), m('Lauerstellung','power',boost=2.2,shell=1)),
'Apus apus': ('flink', m('Luftschnapp','wind',p=1,vs={'I':1.3}), m('Turboflug','speed',p=1.1,fast=3)),
'Falco tinnunculus': ('auge', m('Krallengriff','claw',p=1), m('Rüttelflug-Sturz','dive',p=1.8,sure=1)),
'Strix aluco': ('lautlos', m('Lautloser Griff','claw',p=1,sure=1), m('Nachtjagd','dive',p=1.3,blind=1)),
'Alcedo atthis': ('jagd', m('Fischstoß','water',p=1), m('Blauer Pfeil','dive',p=1.6,sure=1,fast=2)),
'Dryocopus martius': ('auge', m('Meißelschnabel','peck',p=1.1), m('Baumhöhle','shield',shell=2,heal=.15)),
'Falco peregrinus': ('jagd', m('Krallenschlag','claw',p=1), m('Rekord-Sturzflug','dive',p=2.2,miss=.2)),
'Ardea alba': ('lauer', m('Speerschnabel','peck',p=1.1), m('Federpracht','wind',p=.6,blind=1)),
'Alopochen aegyptiaca': ('bande', m('Flügelbug-Schlag','wind',p=1), m('Revierwut','power',p=1.5,recoil=.08)),
'Cygnus atratus': ('fell', m('Flügelschlag','wind',p=1), m('Schwanenwut','wind',p=1.7,recoil=.1)),
'Prunella modularis': ('tarn', m('Pick','peck',p=1), m('Heckenversteck','speed',jump=2,heal=.15)),
# Insekten
'Coccinella septempunctata': ('warn', m('Läusejagd','bite',p=1,vs={'I':1.3}), m('Bitteres Blut','poison',p=.5,poison=3)),
'Harmonia axyridis': ('schwarm', m('Läusefresser','bite',p=1), m('Schwarm-Invasion','swarm',k=3,p=.45)),
'Apis mellifera': ('stachel', m('Stachelstich','sting',p=1,poison=1), m('Schwänzeltanz','heal',heal=.3)),
'Bombus terrestris': ('pelz', m('Brummstoß','wind',p=1), m('Pollenladung','power',boost=1.6,heal=.1)),
'Vespa crabro': ('jagd', m('Kieferzange','bite',p=1,vs={'I':1.3}), m('Hornissenstich','sting',p=1.6,poison=2,miss=.15)),
'Pyrrhocoris apterus': ('warn', m('Saugrüssel','drain',p=.9,drain=.4), m('Feuerwanzen-Schar','swarm',k=3,p=.4)),
'Episyrphus balteatus': ('schwirr', m('Schwirrstoß','wind',p=1), m('Wespen-Verkleidung','cloud',blind=1,jump=1)),
'Aglais io': ('tarn', m('Flügelschlag','wind',p=1), m('Augenflecken-Schreck','cloud',p=.6,blind=1)),
'Aglais urticae': ('schwirr', m('Flügelschlag','wind',p=1), m('Sonne tanken','heal',heal=.25,fast=2)),
'Gonepteryx rhamni': ('kalt', m('Flatterstoß','wind',p=1), m('Frostschutz','shield',shell=2,regen=[3,.06])),
'Chrysoperla carnea': ('jagd', m('Blattlauslöwe','bite',p=1,vs={'I':1.4}), m('Stinkdrüse','cloud',p=.4,blind=1)),
'Aeshna cyanea': ('auge', m('Fangkorb','bite',p=1.1,vs={'I':1.4}), m('Jagdflug','speed',k=2,p=.8,sure=1)),
'Macroglossum stellatarum': ('schwirr', m('Schwirrflug','wind',p=1), m('Kolibri-Turbo','speed',fast=3,jump=1)),
'Lucanus cervus': ('panzer', m('Geweihzange','bite',p=1.2), m('Kraftwurf','power',p=2,miss=.25)),
'Typhaeus typhoeus': ('panzer', m('Hornstoß','bite',p=1.1), m('Mistkugel-Rammstoß','seed',p=1.6)),
'Erannis defoliaria': ('kalt', m('Flatterstoß','wind',p=1), m('Raupenfraß','leaf',p=1.2,vs={'P':1.5})),
'Operophtera brumata': ('kalt', m('Raupenbiss','bite',p=1,vs={'P':1.3}), m('Raupenheer','swarm',k=3,p=.4)),
'Phlogophora meticulosa': ('tarn', m('Flatterstoß','wind',p=1), m('Welkes-Blatt-Tarnung','speed',jump=2)),
'Corythucha ciliata': ('schwarm', m('Saugstich','drain',p=.9,drain=.4), m('Massenbefall','swarm',k=3,p=.35)),
# Spinnen und Asseln
'Zoropsis spinimana': ('lauer', m('Klauenbiss','bite',p=1), m('Sprungangriff','claw',p=1.6,sure=1)),
'Araneus diadematus': ('seide', m('Giftbiss','sting',p=1,poison=1), m('Radnetz','web',p=.5,trap=.8)),
'Porcellio scaber': ('assel', m('Panzerstoß','power',p=1), m('Feuchtversteck','shield',shell=2,heal=.1)),
'Argiope bruennichi': ('seide', m('Giftbiss','sting',p=1,poison=1), m('Zickzack-Netz','web',p=.4,trap=.9)),
'Pholcus phalangioides': ('klett', m('Langbeinhieb','claw',p=1), m('Zitter-Wirbel','speed',jump=2)),
'Larinioides sclopetarius': ('seide', m('Giftbiss','sting',p=1,poison=1), m('Laternen-Netz','web',p=.6,trap=.7)),
'Philoscia muscorum': ('assel', m('Panzerstoß','power',p=1), m('Flinker Rückzug','speed',jump=1,fast=2)),
# Pflanzen (angelehnt an Pflanzen-Pokemon: Rasierblatt, Rankenhieb, Saugsamen, Solarstrahl, Giftpuder, Synthese ...)
'Bellis perennis': ('photo', m('Blütenwirbel','leaf',p=.9), m('Sonnenblick','heal',regen=[3,.08],shell=1)),
'Taraxacum officinale': ('wurzel', m('Pusteblume','seed',p=1), m('Schirmchenflug','seed',k=3,p=.42)),
'Urtica dioica': ('brenn', m('Brennhaar-Stich','sting',p=1,poison=1,vs={'M':1.3}), m('Nesselpeitsche','vine',p=.7,poison=3)),
'Plantago lanceolata': ('wurzel', m('Blattpeitsche','vine',p=1), m('Heilsaft','heal',heal=.3,clean=1)),
'Quercus robur': ('rinde', m('Eichelhagel','seed',p=1.1), m('Eichenschild','shield',shell=2,heal=.1)),
'Fagus sylvatica': ('rinde', m('Astschlag','vine',p=1), m('Bucheckernhagel','seed',k=3,p=.45)),
'Acer pseudoplatanus': ('rinde', m('Rasierblatt','leaf',p=1,vs={'A':1.3}), m('Propellersamen','seed',k=2,p=.6,sure=1)),
'Hedera helix': ('klett', m('Rankenhieb','vine',p=.9,slow=1), m('Umklammern','vine',p=.5,trap=.8)),
'Ficaria verna': ('photo', m('Rasierblatt','leaf',p=1), m('Frühlingsspross','heal',regen=[3,.1])),
'Anemone nemorosa': ('giftsaft', m('Blütenstoß','leaf',p=1), m('Giftpuder','poison',p=.4,poison=3)),
'Cardamine pratensis': ('duft', m('Blütenstoß','leaf',p=1), m('Schaumversteck','speed',jump=2,heal=.1)),
'Allium ursinum': ('duft', m('Knoblauchduft','cloud',p=1,vs={'I':1.3}), m('Duftwolke','cloud',p=.5,blind=1)),
'Arum maculatum': ('giftsaft', m('Rasierblatt','leaf',p=1), m('Fliegenfalle','web',p=.5,trap=1,vs={'I':1.5})),
'Ophrys apifera': ('duft', m('Blütenstoß','leaf',p=1), m('Bienen-Täuschung','cloud',blind=1,jump=1)),
'Viscum album': ('wurzel', m('Klebbeere','seed',p=1), m('Saugsamen','drain',p=.4,leech=4)),
# Pilze und Flechten
'Trametes versicolor': ('zaeh', m('Sporenstoß','spore',p=1), m('Zähe Rinde','shield',shell=2)),
'Amanita muscaria': ('giftpilz', m('Sporenstoß','spore',p=1), m('Giftpilz','poison',p=.3,poison=4)),
'Coprinus comatus': ('sporen', m('Sporenstoß','spore',p=1), m('Tintenspritzer','cloud',p=.6,blind=1)),
'Auricularia auricula-judae': ('zersetz', m('Glibberhieb','slime',p=1), m('Wackelohr','speed',jump=1,heal=.15)),
'Fuligo septica': ('schleim', m('Schleimfaden','slime',p=.7,slow=2), m('Wandernder Schleim','slime',p=.5,trap=.7)),
'Flammulina velutipes': ('kalt', m('Sporenstoß','spore',p=1), m('Frostfest','shield',shell=2,regen=[2,.08])),
'Coprinellus micaceus': ('sporen', m('Sporenstoß','spore',p=1), m('Glitzerstaub','cloud',p=.5,blind=1)),
'Ganoderma adspersum': ('zersetz', m('Holzfäule-Stoß','spore',p=1.1,vs={'P':1.3}), m('Sporenwolke','poison',p=.4,poison=3)),
'Stereum hirsutum': ('zaeh', m('Sporenstoß','spore',p=1), m('Haarige Kruste','shield',shell=2)),
'Xanthoria parietina': ('zersetz', m('Sporenstoß','spore',p=1), m('Doppelleben','heal',heal=.3)),
# Saeugetiere
'Sciurus vulgaris': ('klett', m('Nagezahn','bite',p=1), m('Nussvorrat','heal',heal=.35)),
'Oryctolagus cuniculus': ('flink', m('Hinterlauf-Tritt','claw',p=1), m('Hakenschlag','speed',jump=1,fast=2)),
'Erinaceus europaeus': ('igel', m('Stachelstoß','thorn',p=1), m('Stachelkugel','shield',p=.4,shell=2)),
'Talpa europaea': ('nase', m('Grabkralle','claw',p=1,vs={'W':1.4}), m('Abtauchen','speed',jump=2)),
'Vulpes vulpes': ('nase', m('Fuchsbiss','bite',p=1.2), m('Mäusesprung','dive',p=1.8,miss=.2)),
'Pipistrellus pipistrellus': ('echo', m('Insektenschnapp','bite',p=1,vs={'I':1.5}), m('Ultraschall','sound',p=1.4,sure=1)),
'Myocastor coypus': ('nager', m('Nagezahn','bite',p=1), m('Abtauchen','water',jump=1,heal=.15)),
# Amphibien und Reptilien
'Bufo bufo': ('haut', m('Zungenschuss','tongue',p=1,vs={'I':1.3}), m('Krötengift','poison',p=.4,poison=3)),
'Rana temporaria': ('feucht', m('Zungenschuss','tongue',p=1,vs={'I':1.3}), m('Froschsprung','water',p=.9,jump=1)),
'Ichthyosaura alpestris': ('nachw', m('Schnappbiss','bite',p=1), m('Wasserwirbel','water',p=.8,heal=.1)),
'Lacerta agilis': ('sonne', m('Schnappbiss','bite',p=1), m('Schwanz abwerfen','speed',jump=2,heal=.1)),
'Lissotriton vulgaris': ('nachw', m('Schnappbiss','bite',p=1), m('Wasserwirbel','water',p=.8,heal=.1)),
# Schnecken
'Cepaea nemoralis': ('haus', m('Raspelzunge','bite',p=1,vs={'P':1.3}), m('Schneckenhaus','shield',shell=2,heal=.1)),
'Helix pomatia': ('haus', m('Raspelzunge','bite',p=1,vs={'P':1.3}), m('Kalkdeckel','shield',shell=3)),
'Cornu aspersum': ('schleim', m('Raspelzunge','bite',p=1,vs={'P':1.3}), m('Schleimspur','slime',p=.5,slow=2)),
}
G = {
'B': [m('Schnabelhieb','peck',p=1), m('Sturzflug','dive',p=1.8,miss=.25)],
'I': [m('Kieferbiss','bite',p=1), m('Schwarmangriff','swarm',k=3,p=.45)],
'S': [m('Giftbiss','sting',p=1,poison=1), m('Netzfalle','web',p=.6,trap=.6)],
'P': [m('Rasierblatt','leaf',p=1), m('Solarstrahl','sun',p=2,cd=4)],
'F': [m('Sporenstoß','spore',p=1), m('Giftsporen','poison',p=.4,poison=3)],
'M': [m('Krallenhieb','claw',p=1), m('Kraftakt','power',p=1.6,recoil=.1)],
'A': [m('Zungenschuss','tongue',p=1), m('Froschsprung','water',p=.9,jump=1)],
'W': [m('Raspelzunge','bite',p=1), m('Schneckenhaus','shield',shell=2,heal=.1)],
}
# Starter: je Stufe Faehigkeit + 2 Attacken
ST = {
'hornisse': {'sci':'Vespa crabro','g':'I','n':['Hornissen-Ei','Hornissen-Larve','Hornissen-Puppe','Hornisse'],
  'pa':['panzer','bande','panzer','jagd'],
  'm':[[m('Kullern','power',p=.8), m('Wabenschutz','shield',shell=2,heal=.1)],
       [m('Hungriger Biss','bite',p=1), m('Arbeiterinnen-Fütterung','heal',heal=.3)],
       [m('Zucken','power',p=.9), m('Verwandlung','heal',heal=.25,boost=1.8)],
       [m('Kieferzange','bite',p=1.1,vs={'I':1.3}), m('Hornissenstich','sting',p=1.6,poison=2,miss=.15)]]},
'tagpfauenauge': {'sci':'Aglais io','g':'I','n':['Tagpfauenauge-Eier','Tagpfauenauge-Raupe','Tagpfauenauge-Puppe','Tagpfauenauge'],
  'pa':['panzer','brenn','panzer','tarn'],
  'm':[[m('Kullern','power',p=.8), m('Brennnessel-Schutz','shield',shell=2,heal=.1)],
       [m('Blattfresser','leaf',p=1,heal=.08,vs={'P':1.3}), m('Dornenkleid','thorn',p=.7,shell=1)],
       [m('Zucken','power',p=.9), m('Verwandlung','heal',heal=.25,boost=1.8)],
       [m('Flügelschlag','wind',p=1.1), m('Augenflecken-Schreck','cloud',p=.8,blind=1)]]},
'grasfrosch': {'sci':'Rana temporaria','g':'A','n':['Froschlaich','Kaulquappe','Jungfrosch','Grasfrosch'],
  'pa':['nachw','feucht','feucht','haut'],
  'm':[[m('Glibberstoß','slime',p=.8), m('Tausend Eier','heal',regen=[3,.09])],
       [m('Raspelmund','bite',p=1), m('Schwarmwirbel','swarm',k=3,p=.42)],
       [m('Hüpfer','water',p=1), m('Abtauchen','water',jump=1,heal=.12)],
       [m('Zungenschuss','tongue',p=1.1,vs={'I':1.3}), m('Weiter Sprung','water',p=1.2,jump=1)]]},
'amsel': {'sci':'Turdus merula','g':'B','n':['Amsel-Ei','Amsel-Nestling','Amsel-Ästling','Amsel'],
  'pa':['assel','bande','tarn','flink'],
  'm':[[m('Wackeln','power',p=.8), m('Nestwärme','heal',regen=[3,.09])],
       [m('Sperrschnabel','peck',p=1), m('Bettelruf','sound',heal=.3)],
       [m('Picken','peck',p=1), m('Ducken und Tarnen','speed',jump=1,heal=.12)],
       [m('Schnabelhieb','peck',p=1.1), m('Alarmruf','sound',p=.6,slow=2,fast=2)]]},
}
# Wer ist gegen wen stark? (Angreifer -> Verteidiger), angelehnt an die Nahrungskette.
# Umgekehrt: wird man von seiner Beute angegriffen, macht sie weniger Schaden.
EFF = {
 'B': {'I': 2, 'S': 2, 'W': 2, 'A': 1.5, 'M': 1.25},
 'A': {'I': 2, 'S': 1.5, 'W': 1.5},
 'M': {'I': 1.5, 'W': 1.5, 'B': 1.25, 'F': 1.25},
 'S': {'I': 2},
 'I': {'P': 2, 'F': 1.25},
 'W': {'P': 2, 'F': 2},
 'F': {'P': 1.5, 'M': 1.25},
 'P': {'A': 1.5, 'M': 1.5, 'B': 1.5, 'S': 1.25},
}

FXALL = sorted({mv[1]['fx'] for v in M.values() for mv in v[1:]} | {mv[1]['fx'] for v in G.values() for mv in v} |
               {mv[1]['fx'] for s in ST.values() for st in s['m'] for mv in st})

def js():
    mv = {k: [v[1], v[2]] for k, v in M.items()}
    pa = {k: v[0] for k, v in M.items()}
    pdef = {k: {'n': v[0], 'd': v[1], **v[2]} for k, v in PDEF.items()}
    return ('const MV = ' + json.dumps(mv, ensure_ascii=True, separators=(',', ':')) + ';'
            + 'const MVG = ' + json.dumps(G, ensure_ascii=True, separators=(',', ':')) + ';'
            + 'const STARTERS = ' + json.dumps(ST, ensure_ascii=True, separators=(',', ':')) + ';'
            + 'const PAS = ' + json.dumps(pa, ensure_ascii=True, separators=(',', ':')) + ';'
            + 'const PASG = ' + json.dumps(PG, ensure_ascii=True, separators=(',', ':')) + ';'
            + 'const PDEF = ' + json.dumps(pdef, ensure_ascii=True, separators=(',', ':')) + ';'
            + 'const EFF = ' + json.dumps(EFF, ensure_ascii=True, separators=(',', ':')) + ';')

if __name__ == '__main__':
    for k, v in M.items():
        assert v[0] in PDEF, (k, v[0])
    for s in ST.values():
        for p in s['pa']: assert p in PDEF
    print('Arten', len(M), 'Effekte', FXALL)
