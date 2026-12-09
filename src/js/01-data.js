// ---------- 01-data: rules tables (races, classes, biomes, monsters, landmark roles, regional training) ----------

const RACES = [
  { id: 'human', name: 'Human', trait: '+1 to every ability', aff: 'A small, steady bonus everywhere' },
  { id: 'elf', name: 'Elf', trait: 'Darkvision, Fey Ancestry, Trance', aff: 'Stronger in forests' },
  { id: 'dwarf', name: 'Dwarf', trait: 'Darkvision, poison resistance, toughness', aff: 'Stronger in mountains and dungeons' },
  { id: 'halfling', name: 'Halfling', trait: 'Lucky, Brave, nimble', aff: 'Stronger in towns and on roads' },
  { id: 'gnome', name: 'Gnome', trait: 'Gnome Cunning (magic saves)', aff: 'Stronger near libraries and wizard towers' },
  { id: 'halfelf', name: 'Half-Elf', trait: 'Skill Versatility, Fey Ancestry', aff: 'Builds Bond faster' },
  { id: 'halforc', name: 'Half-Orc', trait: 'Relentless Endurance, Savage Attacks', aff: 'Stronger below half HP' },
  { id: 'dragonborn', name: 'Dragonborn', trait: 'Breath weapon, element resistance', aff: 'Stronger in weather that matches their ancestry' },
  { id: 'tiefling', name: 'Tiefling', trait: 'Fire resistance, Infernal Legacy', aff: 'Stronger at night' },
];

// hd = hit die. trainer = which regional score unlocks it (see TRAINING).
const CLASSES = [
  { id: 'barbarian', name: 'Barbarian', hd: 12, role: 'Tank, striker' },
  { id: 'bard', name: 'Bard', hd: 8, role: 'Support' },
  { id: 'cleric', name: 'Cleric', hd: 8, role: 'Healer, support' },
  { id: 'druid', name: 'Druid', hd: 8, role: 'Control, healer' },
  { id: 'fighter', name: 'Fighter', hd: 10, role: 'Tank, striker' },
  { id: 'monk', name: 'Monk', hd: 8, role: 'Skirmisher' },
  { id: 'paladin', name: 'Paladin', hd: 10, role: 'Tank, striker' },
  { id: 'ranger', name: 'Ranger', hd: 10, role: 'Ranged striker' },
  { id: 'rogue', name: 'Rogue', hd: 8, role: 'Striker' },
  { id: 'sorcerer', name: 'Sorcerer', hd: 6, role: 'Blaster' },
  { id: 'warlock', name: 'Warlock', hd: 8, role: 'Blaster, debuffer' },
  { id: 'wizard', name: 'Wizard', hd: 6, role: 'Control' },
];
const TRADES = [
  { id: 'hunter', name: 'Hunter' }, { id: 'trapper', name: 'Trapper' }, { id: 'fisher', name: 'Fisher' },
  { id: 'herbalist', name: 'Herbalist' }, { id: 'spelunker', name: 'Spelunker' }, { id: 'sailor', name: 'Sailor' },
  { id: 'miner', name: 'Miner' }, { id: 'scribe', name: 'Scribe' }, { id: 'healer', name: 'Healer' },
  { id: 'performer', name: 'Performer' }, { id: 'teamster', name: 'Teamster' }, { id: 'smith', name: 'Smith' },
];

// Terrain under the party. enc = encounter chance per 100 m walked, lvl = danger bonus.
const BIOMES = {
  town:    { name: 'Town', safe: true, enc: 0, lvl: 0, desc: 'Safe streets. No monsters here.' },
  road:    { name: 'Road', enc: 1.5, lvl: 0, desc: 'Traveled roads. Bandits are rare.' },
  wilds:   { name: 'Wilds', enc: 4, lvl: 0, desc: 'Open country between towns.' },
  farm:    { name: 'Wilds', enc: 3, lvl: 0, desc: 'Fields and pasture.' },
  forest:  { name: 'Deepwood', enc: 6, lvl: 1, desc: 'Dark forest. Beasts and goblins.' },
  wetland: { name: 'Mire', enc: 7, lvl: 1, desc: 'Marsh and bog. Lizardfolk and hags.' },
  water:   { name: 'Waters', enc: 5, lvl: 1, desc: 'Deep water. Sahuagin and giant crabs.' },
  rock:    { name: 'Highlands', enc: 5, lvl: 2, desc: 'Rock and cliff. Giants and harpies.' },
  grave:   { name: 'Undead lair', enc: 9, lvl: 1, desc: 'Graves that do not stay quiet at night.' },
  quarry:  { name: 'Dungeon', enc: 9, lvl: 2, desc: 'Old workings full of things that hate light.' },
};

// Monsters by biome: [name, minimum level]. Picked by area level.
const MONSTERS = {
  road:    [['Bandit', 1], ['Giant rat swarm', 1], ['Bandit captain', 4], ['Highwayman gang', 6]],
  wilds:   [['Wolf', 1], ['Bandit', 1], ['Gnoll', 2], ['Worg', 3], ['Ogre', 5], ['Wyvern', 8]],
  farm:    [['Giant rat swarm', 1], ['Wolf', 1], ['Gnoll', 2], ['Ankheg', 3], ['Ogre', 5]],
  forest:  [['Wolf', 1], ['Goblin', 1], ['Giant spider', 2], ['Dryad', 3], ['Owlbear', 4], ['Green hag', 6], ['Treant', 9]],
  wetland: [['Giant frog', 1], ['Lizardfolk', 1], ['Bullywug', 2], ['Will-o\'-wisp', 3], ['Green hag', 5], ['Black dragon wyrmling', 6]],
  water:   [['Giant crab', 1], ['Merrow', 3], ['Sahuagin', 2], ['Water elemental', 6]],
  rock:    [['Harpy', 1], ['Griffon', 3], ['Hill giant', 5], ['Stone giant', 8]],
  grave:   [['Skeleton', 1], ['Zombie', 1], ['Ghoul', 2], ['Wight', 4], ['Wraith', 6]],
  quarry:  [['Kobold', 1], ['Giant centipede', 1], ['Grick', 2], ['Gelatinous cube', 3], ['Basilisk', 5]],
};

// Real places -> game roles. icon names are drawn by drawIcon() in 04-map.
const ROLES = {
  inn:     { name: 'Inn', icon: 'bed', desc: 'Rest to restore HP. Becomes your respawn point.' },
  camp:    { name: 'Campsite', icon: 'tent', desc: 'A safe place to camp in the wild.' },
  temple:  { name: 'Temple', icon: 'temple', desc: 'Healing, resurrection, curses lifted.' },
  tower:   { name: 'Wizard tower', icon: 'tower', desc: 'Buy and learn spells.' },
  tavern:  { name: 'Tavern', icon: 'mug', desc: 'Rumors, quests and companions for hire.' },
  forge:   { name: 'Blacksmith', icon: 'anvil', desc: 'Craft and upgrade weapons and armor.' },
  post:    { name: 'Trading post', icon: 'coin', desc: 'Buy basic gear and sell loot.' },
  lair:    { name: 'Undead lair', icon: 'skull', desc: 'The dead walk here, most of all at night.' },
  dungeon: { name: 'Dungeon', icon: 'cave', desc: 'Ore, Sigil Stones and worse.' },
  grove:   { name: 'Druid grove', icon: 'tree', desc: 'A place of green magic.' },
  enclave: { name: 'Wizard enclave', icon: 'star', desc: 'Enchant your gear.' },
  ruins:   { name: 'Ancient ruins', icon: 'column', desc: 'Lore and rare loot.' },
  spring:  { name: 'Sacred spring', icon: 'drop', desc: 'Raw magic wells up from below.' },
  wonder:  { name: 'Natural wonder', icon: 'peak', desc: 'A place where the land itself is strange.' },
  guard:   { name: 'Guard post', icon: 'shield', desc: 'Bounties on local monsters.' },
  vault:   { name: 'Guild vault', icon: 'chest', desc: 'Gold kept here is never lost.' },
  stage:   { name: 'Playhouse', icon: 'harp', desc: 'Bards gather and perform here.' },
};

// Inn prices per night by kind of real lodging.
const INN_PRICE = { motel: 4, hostel: 3, guest_house: 6, hotel: 8, camp_site: 0 };

// Regional training: a score from nearby features (see regionScores in 03-osm). >= TRAIN_MIN unlocks.
const TRAIN_MIN = 3;
const TRAINING = {
  // classes
  ranger:    f => f.natForest * 5 + f.forest * 0.15 + f.hunt * 3,
  druid:     f => f.river * 0.6 + f.spring * 2 + f.reserve * 2 + f.wetland * 0.3,
  sorcerer:  f => f.wonder * 2.5 + f.spring * 1.5 + f.peak * 0.4,
  warlock:   f => f.cave * 2 + f.wonder * 1.5 + f.grave * 0.3 + f.ruins * 0.4,
  rogue:     f => f.coast * 3 + f.marina * 2 + f.bank * 0.6 + f.bar * 0.3,
  fighter:   f => TRAIN_MIN + f.guard * 0.5 + f.quarry,   // every town trains Fighters
  barbarian: f => f.quarry * 1.2 + f.natForest * 2 + f.forest * 0.08,
  wizard:    f => f.uni * 4 + f.library * 1.5,
  cleric:    f => f.worship * 0.6,
  paladin:   f => f.worship * 0.35 + f.guard * 0.6 + f.memorial * 0.5,
  bard:      f => f.stage * 3 + f.bar * 0.5,
  monk:      f => f.monastery * 4 + f.peak * 0.3,
  // trades
  hunter:    f => f.natForest * 5 + f.forest * 0.15 + f.hunt * 3,
  trapper:   f => f.natForest * 3 + f.wetland * 0.5 + f.river * 0.3,
  fisher:    f => f.river * 0.8 + f.lake * 0.4 + f.marina * 2 + f.spring,
  herbalist: f => f.reserve * 2 + f.wetland * 0.5 + f.park * 0.2,
  spelunker: f => f.cave * 3 + f.wonder * 2,
  sailor:    f => f.coast * 5 + f.marina * 3,
  miner:     f => f.quarry * 2 + f.mine * 3,
  scribe:    f => f.library * 2 + f.uni * 2,
  healer:    f => f.worship * 0.3 + f.hospital * 2,
  performer: f => f.stage * 3,
  teamster:  f => f.rail * 0.6 + f.bigroad * 0.4,
  smith:     f => f.forge * 2,
};

const XP_LEVELS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
