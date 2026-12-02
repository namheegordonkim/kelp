import p5 from "p5";

declare const BUILD_ID: string;

// Card definitions. Playing a card pays its cost from the global pool immediately.
const CARDS: Record<string, { cost: number; short: string; text: string }> = {
  Farm: { cost: 1, short: "Develop a plain", text: "Develops the plain this card came from by 1 level: every settlement around that plain gains +1 yield per turn." },
  Fish: { cost: 1, short: "Develop water", text: "Develops the lake or sea hex this card came from by 1 level: every settlement around it gains +1 yield per turn." },
  Mine: { cost: 1, short: "Develop a mountain", text: "Develops the mountain this card came from by 1 level: every settlement around it gains +1 yield per turn." },
  Lumber: { cost: 1, short: "Develop a forest", text: "Develops the forest this card came from by 1 level: every settlement around it gains +1 yield per turn." },
  Mill: { cost: 4, short: "+1 per 3 plain levels", text: "Permanent: +1 yield per turn for every 3 development levels on the plains around this settlement." },
  House: { cost: 2, short: "+1 population", text: "+1 population now: one more card each turn, and one more yield consumed each turn." },
  Granary: { cost: 3, short: "Growth +2", text: "Permanent: population grows by 2 instead of 1 at the end of a round. One per settlement." },
  "Crop Rotation": { cost: 0, short: "Swap 2 cards", text: "Swap up to 2 cards in your hand for new draws." },
};

// A settlement's deck: the base cards plus the production cards each surrounding hex adds; all counts are placeholders.
const BASE_CARDS = ["House", "Granary", "Crop Rotation"];
const TERRAIN_CARDS: Record<string, string[]> = {
  plain: ["Farm", "Farm", "Mill"],
  mountain: ["Mine", "Mine"],
  lake: ["Fish", "Fish"],
  sea: ["Fish", "Fish"],
  forest: ["Lumber", "Lumber"],
};
// The terrain each production card develops.
const CARD_TERRAINS: Record<string, string[]> = { Farm: ["plain"], Fish: ["lake", "sea"], Mine: ["mountain"], Lumber: ["forest"] };
// Arrows from a settlement's corner toward the hexes around it, by screen angle in degrees.
const ARROWS: [number, string][] = [[-90, "↑"], [90, "↓"], [-150, "↖"], [-30, "↗"], [150, "↙"], [30, "↘"]];
const TOWN_TYPES: Record<string, string> = { plain: "Farming town", mountain: "Mining town", lake: "Fishing town", sea: "Fishing town", forest: "Logging camp" };
const TERRAIN_COLORS: Record<string, number[]> = {
  plain: [112, 150, 80],
  lake: [80, 140, 196],
  sea: [38, 76, 132],
  forest: [42, 84, 56],
  mountain: [118, 112, 106],
};
const FOUND_COST = 15;
const ROAD_COST = 3;

// Global action cards: one-time consumables, offered after founding a settlement and after surviving a round.
const GLOBAL_CARDS: Record<string, { text: string; target: string }> = {
  Survey: { text: "+1 level to a hex with one of your settlements on its corners.", target: "hex" },
  Charter: { text: "Your next settlement has no founding cost; its roads still cost.", target: "" },
  Overtime: { text: "One extra turn this round.", target: "" },
  Reform: { text: "Permanently remove a card from this settlement's deck.", target: "card" },
  Guild: { text: "Add a copy of a production card to this settlement's deck.", target: "card" },
};
const GLOBAL_HAND_SIZE = 3;

// Local governance policies: what each settlement's automatic card selection maximizes. Switching is free at any time.
const POLICIES: Record<string, string> = {
  Quota: "Quota policy: selects cards that pay back before this round's quota is checked.",
  Growth: "Growth policy: invests for the next two rounds, adding Houses and a Granary while the settlement stays in surplus.",
  Manual: "Manual policy: selects nothing; you choose the cards.",
};

// The whole game lives in this one object; every frame reads input, updates it, and draws it.
// Economy values are placeholders: the pool starts at 10, the capital starts with population 5 and base yield 10,
// later settlements start with population 2 and base yield 4, and the quota of 30 makes idling fail.
const G = {
  radius: 3,
  size: 30,
  // Each hex has a development level; every level gives +1 yield per turn to every settlement on its corners.
  tiles: [] as { q: number; r: number; terrain: string; level: number }[],
  // Hex corners and edges, in units of the hex size from the map centre, as on a Catan board.
  vertices: [] as { x: number; y: number; tiles: number[]; neighbors: number[] }[],
  edges: [] as { a: number; b: number; tiles: number[]; road: boolean }[],
  settlements: [] as {
    vertex: number;
    type: string;
    population: number;
    baseYield: number;
    mills: number;
    granary: boolean;
    // Each card remembers the hex it came from, or -1 for base cards, so production develops its own source hex.
    drawPile: { name: string; tile: number }[];
    hand: { name: string; tile: number }[];
    discard: { name: string; tile: number }[];
    toDraw: number;
    // The local policy, the hand positions selected to play, and whether the optimizer should select again.
    policy: string;
    selected: number[];
    replan: boolean;
  }[],
  // Settlements whose selected cards are played this frame, and an End turn waiting for those plays to take effect.
  playQueue: [] as number[],
  endTurnPending: false,
  current: -1,
  selectedVertex: -1,
  picked: -1,
  swaps: 0,
  // Hand positions marked for Crop Rotation, swapped together when the player confirms.
  swapMarks: [] as number[],
  // Global action cards held, the card picked from them, and its target: a hex for Survey, a hand position for Reform or Guild.
  globalHand: [] as string[],
  globalPicked: -1,
  globalTarget: -1,
  // A pending reward: up to 3 offered global cards, the one picked, and why they are offered.
  offer: [] as string[],
  offerPicked: -1,
  offerReason: "",
  charter: false,
  extraTurns: 0,
  wasPressed: false,
  phase: "found" as "found" | "play" | "reward" | "met" | "missed",
  round: 1,
  turn: 1,
  turnsPerRound: 3,
  quota: 30,
  startPool: 10,
  pool: 10,
};

// An island: the outer ring is sea, and the inner hexes are random land.
for (let q = -G.radius; q <= G.radius; q++) {
  for (let r = -G.radius; r <= G.radius; r++) {
    if (Math.abs(q + r) > G.radius) continue;
    const roll = Math.random();
    let terrain = roll < 0.4 ? "plain" : roll < 0.55 ? "lake" : roll < 0.78 ? "forest" : "mountain";
    if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === G.radius) terrain = "sea";
    G.tiles.push({ q, r, terrain, level: 0 });
  }
}

// Build the shared corners and edges of the hexes; neighbouring hexes share them.
const vertexKeys = new Map<string, number>();
const edgeKeys = new Map<string, number>();
for (let i = 0; i < G.tiles.length; i++) {
  const t = G.tiles[i];
  const corners: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - 30);
    const x = Math.sqrt(3) * (t.q + t.r / 2) + Math.cos(a);
    const y = 1.5 * t.r + Math.sin(a);
    const key = `${Math.round(x * 100)},${Math.round(y * 100)}`;
    let v = vertexKeys.get(key);
    if (v === undefined) {
      v = G.vertices.length;
      vertexKeys.set(key, v);
      G.vertices.push({ x, y, tiles: [], neighbors: [] });
    }
    G.vertices[v].tiles.push(i);
    corners.push(v);
  }
  for (let k = 0; k < 6; k++) {
    const a = corners[k];
    const b = corners[(k + 1) % 6];
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    let e = edgeKeys.get(key);
    if (e === undefined) {
      e = G.edges.length;
      edgeKeys.set(key, e);
      G.edges.push({ a, b, tiles: [], road: false });
      G.vertices[a].neighbors.push(b);
      G.vertices[b].neighbors.push(a);
    }
    G.edges[e].tiles.push(i);
  }
}

// Expose the game state in development so local tests can set up situations directly.
if (import.meta.env.DEV) (window as unknown as { G: typeof G }).G = G;

new p5((p: p5) => {
  p.setup = () => {
    p.createCanvas(p.windowWidth, p.windowHeight);
  };

  p.windowResized = () => {
    p.resizeCanvas(p.windowWidth, p.windowHeight);
  };

  p.draw = () => {
    // Road network: label every corner reached from a settlement by roads with its network number.
    const network = new Array(G.vertices.length).fill(-1);
    const networkSizes: number[] = [];
    for (const st of G.settlements) {
      if (network[st.vertex] >= 0) continue;
      const id = networkSizes.length;
      networkSizes.push(0);
      network[st.vertex] = id;
      const stack = [st.vertex];
      while (stack.length > 0) {
        const v = stack.pop() as number;
        for (const e of G.edges) {
          if (!e.road) continue;
          const n = e.a === v ? e.b : e.b === v ? e.a : -1;
          if (n >= 0 && network[n] < 0) {
            network[n] = id;
            stack.push(n);
          }
        }
      }
    }
    for (const st of G.settlements) networkSizes[network[st.vertex]] += 1;

    // Yield per settlement: base, +1 per development level of every hex around it, Mills on the plains around it,
    // and +1 for each other settlement on its road network.
    const yields = G.settlements.map((s) => {
      const around = G.vertices[s.vertex].tiles;
      const levels = around.reduce((a, t) => a + G.tiles[t].level, 0);
      const plainLevels = around.filter((t) => G.tiles[t].terrain === "plain").reduce((a, t) => a + G.tiles[t].level, 0);
      return s.baseYield + levels + s.mills * Math.floor(plainLevels / 3) + networkSizes[network[s.vertex]] - 1;
    });
    const nets = G.settlements.map((s, i) => yields[i] - s.population);
    const totalNet = nets.reduce((a, b) => a + b, 0);
    const roadCost = ROAD_COST;

    // How many settlements sit around each hex; a developed hex pays every one of them.
    const settlementsAround = G.tiles.map((tile, t) => G.settlements.filter((s) => G.vertices[s.vertex].tiles.includes(t)).length);

    // Where settlements may go: any free corner touching land, with no Catan-style distance rule.
    const occupied = new Array(G.vertices.length).fill(false);
    for (const st of G.settlements) occupied[st.vertex] = true;
    const canFound = G.vertices.map((v, i) => v.tiles.some((t) => G.tiles[t].terrain !== "sea") && !occupied[i]);

    // Roads are automatic: founding on the selected corner builds the cheapest land route to the nearest settlement,
    // where existing roads cost almost nothing and each new segment counts 1 (Dijkstra's algorithm).
    const route: number[] = [];
    let routeFound = false;
    if (G.phase === "play" && G.selectedVertex >= 0 && canFound[G.selectedVertex]) {
      const dist = new Array(G.vertices.length).fill(Infinity);
      const via = new Array(G.vertices.length).fill(-1);
      const done = new Array(G.vertices.length).fill(false);
      dist[G.selectedVertex] = 0;
      let target = -1;
      for (;;) {
        let v = -1;
        for (let i = 0; i < G.vertices.length; i++) if (!done[i] && dist[i] < Infinity && (v < 0 || dist[i] < dist[v])) v = i;
        if (v < 0) break;
        if (occupied[v]) {
          target = v;
          break;
        }
        done[v] = true;
        for (let i = 0; i < G.edges.length; i++) {
          const e = G.edges[i];
          if (!e.tiles.some((t) => G.tiles[t].terrain !== "sea")) continue;
          const n = e.a === v ? e.b : e.b === v ? e.a : -1;
          if (n < 0 || done[n]) continue;
          const d = dist[v] + (e.road ? 0.001 : 1);
          if (d < dist[n]) {
            dist[n] = d;
            via[n] = i;
          }
        }
      }
      if (target >= 0) {
        routeFound = true;
        for (let v = target; v !== G.selectedVertex; ) {
          route.push(via[v]);
          v = G.edges[via[v]].a === v ? G.edges[via[v]].b : G.edges[via[v]].a;
        }
      }
    }
    const newSegments = route.filter((i) => !G.edges[i].road).length;
    // A Charter waives the founding cost of the next settlement; its roads still cost.
    const foundTotal = (G.charter ? 0 : FOUND_COST) + newSegments * roadCost;

    const st = G.current >= 0 ? G.settlements[G.current] : null;
    const reasons: Record<string, string> = {
      Granary: st && st.granary ? "This settlement already has a Granary." : "",
    };

    // The picked global card and, until its target is valid, what the player still has to do.
    const globalName = G.globalPicked >= 0 && G.globalPicked < G.globalHand.length ? G.globalHand[G.globalPicked] : "";
    const cardTarget = st && G.globalTarget >= 0 && G.globalTarget < st.hand.length ? st.hand[G.globalTarget] : null;
    let globalReason = "";
    if (globalName === "Survey" && !(G.globalTarget >= 0 && G.globalTarget < G.tiles.length && settlementsAround[G.globalTarget] > 0)) globalReason = "Tap a hex with one of your settlements on its corners.";
    if (globalName === "Charter" && G.charter) globalReason = "A Charter is already waiting for your next settlement.";
    if ((globalName === "Reform" || globalName === "Guild") && !cardTarget) globalReason = "Tap a card in this settlement's hand.";
    if (globalName === "Guild" && cardTarget && !CARD_TERRAINS[cardTarget.name]) globalReason = "Guild copies production cards only: Farm, Fish, Mine, or Lumber.";

    // Layout: a side panel in landscape, as in Balatro, and a top panel in portrait.
    // The action row ends the side panel in landscape and sits at the bottom of the screen in portrait, near the thumb.
    // The hand sits above the bottom edge or the action row, and the map gets the rest.
    const landscape = p.width > p.height;
    const panelW = landscape ? Math.min(320, p.width * 0.4) : p.width;
    const panelH = landscape ? p.height : 190;
    const mapX = landscape ? panelW : 0;
    const mapY = landscape ? 0 : panelH;
    const mapW = p.width - mapX;
    const pad = 12;
    const bx = pad;
    const bw = panelW - 2 * pad;
    const quotaY = pad;
    const quotaH = 102;
    const statsY = quotaY + quotaH + 10;
    const rowH = 52;
    const rowX = landscape ? bx : mapX + 12;
    const rowW = landscape ? bw : mapW - 24;
    const rowY = landscape ? statsY + 56 + 10 : p.height - rowH - 18;
    // The local policy selector sits at the top of the hand area in portrait and below the action row in landscape.
    // In landscape the hand area also leaves room below the cards for the build and deck labels.
    const policyRowH = landscape ? 0 : 36;
    const handH = (landscape ? 194 : 178) + policyRowH;
    const handY = landscape ? p.height - handH : rowY - 8 - handH;
    const policyX = landscape ? bx : mapX + 12;
    const policyY = landscape ? rowY + rowH + 12 : handY + 6;
    const policyW = landscape ? bw : mapW - 24;
    const policyH = landscape ? 36 : 28;
    const policyNames = Object.keys(POLICIES);
    const segmentW = (policyW - (policyNames.length - 1) * 6) / policyNames.length;
    // The top 30 pixels of the map area hold the info line, so the hexes sit below it.
    const mapH = handY - mapY - 30;
    const cx = mapX + mapW / 2;
    const cy = mapY + 30 + mapH / 2;
    G.size = Math.min((mapW * 0.92) / ((2 * G.radius + 1) * Math.sqrt(3)), (mapH * 0.92) / (3 * G.radius + 2));

    // Hand area: a details line, then the current settlement's cards.
    const handSize = st ? st.hand.length : 0;
    const gap = 8;
    const cardH = 110;
    const cardW = Math.min(80, (mapW - 24 - (handSize - 1) * gap) / Math.max(1, handSize));
    const cardsX = mapX + (mapW - (handSize * cardW + (handSize - 1) * gap)) / 2;
    const detailsY = handY + 6 + policyRowH;
    const cardsY = handY + 62 + policyRowH;

    // What is waiting for confirmation: a capital corner, Crop Rotation marks, a global card, or a settlement corner.
    // While something waits, the action row shows Cancel and a confirm button. Otherwise it shows End turn, which plays
    // every settlement's selected cards first, and, when the current settlement has a selection, a Play button for it now.
    let pending = "";
    if (G.phase === "found" && G.selectedVertex >= 0) pending = "capital";
    else if (G.phase === "play" && G.swaps > 0) pending = "swap";
    else if (G.phase === "play" && globalName !== "") pending = "global";
    else if (G.phase === "play" && G.selectedVertex >= 0) pending = "found";
    else if (G.phase === "play" && st && st.selected.length > 0) pending = "selection";
    const cancelW = pending === "selection" ? rowW * 0.42 : pending !== "" ? rowW * 0.34 : 0;
    const confirmX = pending !== "" ? rowX + cancelW + 8 : rowX;
    const confirmW = rowW - (confirmX - rowX);

    // The round result box and its button.
    const boxW = Math.min(320, p.width - 40);
    const boxH = 190;
    const boxX = (p.width - boxW) / 2;
    const boxY = p.height / 2 - boxH / 2;
    const resultX = boxX + 20;
    const resultY = boxY + boxH - 64;
    const resultW = boxW - 40;
    const resultH = 48;

    // Global hand: small cards in the map's top-right corner, one slot per card the hand can hold.
    const slotW = 50;
    const slotH = 66;
    const slotsY = mapY + 34;
    const slotsX = mapX + mapW - 12 - GLOBAL_HAND_SIZE * (slotW + 6) + 6;

    // The reward box: the offered cards side by side, then Skip and Take.
    const rewardW = Math.min(360, p.width - 24);
    const rewardH = 280;
    const rewardX = (p.width - rewardW) / 2;
    const rewardY = p.height / 2 - rewardH / 2;
    const offerW = (rewardW - 40 - 16) / 3;
    const offerH = 150;
    const offerY = rewardY + 52;
    const skipX = rewardX + 20;
    const skipW = (rewardW - 48) * 0.34;
    const takeX = skipX + skipW + 8;
    const takeW = rewardW - 40 - skipW - 8;
    const choiceY = rewardY + rewardH - 64;
    const choiceH = 48;

    // Input: poll the pointer and act only on the frame it goes down.
    const justPressed = p.mouseIsPressed && !G.wasPressed;
    G.wasPressed = p.mouseIsPressed;
    const overCancel = pending !== "" && p.mouseX >= rowX && p.mouseX <= rowX + cancelW && p.mouseY >= rowY && p.mouseY <= rowY + rowH;
    const overConfirm = p.mouseX >= confirmX && p.mouseX <= confirmX + confirmW && p.mouseY >= rowY && p.mouseY <= rowY + rowH;
    const overResult = p.mouseX >= resultX && p.mouseX <= resultX + resultW && p.mouseY >= resultY && p.mouseY <= resultY + resultH;
    const overSkip = p.mouseX >= skipX && p.mouseX <= skipX + skipW && p.mouseY >= choiceY && p.mouseY <= choiceY + choiceH;
    const overTake = p.mouseX >= takeX && p.mouseX <= takeX + takeW && p.mouseY >= choiceY && p.mouseY <= choiceY + choiceH;
    let overOffer = -1;
    for (let i = 0; i < G.offer.length; i++) {
      const x = rewardX + 20 + i * (offerW + 8);
      if (p.mouseX >= x && p.mouseX <= x + offerW && p.mouseY >= offerY && p.mouseY <= offerY + offerH) overOffer = i;
    }
    let overGlobal = -1;
    for (let i = 0; i < G.globalHand.length; i++) {
      const x = slotsX + i * (slotW + 6);
      if (p.mouseX >= x && p.mouseX <= x + slotW && p.mouseY >= slotsY && p.mouseY <= slotsY + slotH) overGlobal = i;
    }
    const overMap = p.mouseX >= mapX && p.mouseY >= mapY && p.mouseY < handY;
    let overPolicy = -1;
    for (let i = 0; i < policyNames.length; i++) {
      const x = policyX + i * (segmentW + 6);
      if (p.mouseX >= x && p.mouseX <= x + segmentW && p.mouseY >= policyY && p.mouseY <= policyY + policyH) overPolicy = i;
    }
    let overCard = -1;
    for (let i = 0; i < handSize; i++) {
      const x = cardsX + i * (cardW + gap);
      if (p.mouseX >= x && p.mouseX <= x + cardW && p.mouseY >= cardsY - 12 && p.mouseY <= cardsY + cardH) overCard = i;
    }

    // The corner nearest the pointer, in hex-size units from the map centre.
    const ux = (p.mouseX - cx) / G.size;
    const uy = (p.mouseY - cy) / G.size;
    let hoveredVertex = -1;
    if (overMap) {
      let best = 0.45;
      for (let i = 0; i < G.vertices.length; i++) {
        const dist = Math.hypot(G.vertices[i].x - ux, G.vertices[i].y - uy);
        if (dist < best) {
          best = dist;
          hoveredVertex = i;
        }
      }
    }
    // The hex under the pointer, for Survey's target: axial coordinates with cube rounding.
    const fq = (Math.sqrt(3) / 3) * ux - uy / 3;
    const fr = (2 / 3) * uy;
    const fs = -fq - fr;
    let rq = Math.round(fq);
    let rr = Math.round(fr);
    const rs = Math.round(fs);
    if (Math.abs(rq - fq) > Math.abs(rr - fr) && Math.abs(rq - fq) > Math.abs(rs - fs)) rq = -rr - rs;
    else if (Math.abs(rr - fr) > Math.abs(rs - fs)) rr = -rq - rs;
    const hoveredTile = overMap ? G.tiles.findIndex((t) => t.q === rq && t.r === rr) : -1;

    // An End turn waits one frame for its card plays, so this frame's yields include them; then the turn resolves.
    if (G.endTurnPending) {
      G.endTurnPending = false;
      G.pool += totalNet;
      for (const s of G.settlements) {
        s.discard.push(...s.hand);
        s.hand = [];
        s.selected = [];
      }
      G.picked = -1;
      if (G.turn < G.turnsPerRound + G.extraTurns) {
        G.turn += 1;
        for (const s of G.settlements) s.toDraw = s.population;
      } else {
        G.phase = G.pool >= G.quota ? "met" : "missed";
      }
    }

    // Update. Taps only select; the action row's confirm button carries out the selected action.
    if (G.phase === "reward") {
      // While a reward is offered, only the offered cards, Skip, and Take respond.
      if (justPressed && overOffer >= 0) {
        G.offerPicked = G.offerPicked === overOffer ? -1 : overOffer;
      } else if (justPressed && (overSkip || (overTake && G.offerPicked >= 0 && G.globalHand.length < GLOBAL_HAND_SIZE))) {
        if (overTake) G.globalHand.push(G.offer[G.offerPicked]);
        G.offer = [];
        G.offerPicked = -1;
        G.offerReason = "";
        G.phase = "play";
      }
    } else if (G.phase === "met" || G.phase === "missed") {
      if (!(justPressed && overResult)) {
        // While the round result shows, only its button responds.
      } else if (G.phase === "met") {
        // The quota is paid and the surplus carries over; each settlement grows with excess yield and shrinks with a shortfall.
        G.pool -= G.quota;
        G.settlements.forEach((s, i) => {
          if (nets[i] > 0) s.population += s.granary ? 2 : 1;
          else if (nets[i] < 0) s.population = Math.max(1, s.population - 1);
          s.toDraw = s.population;
        });
        G.round += 1;
        G.turn = 1;
        G.extraTurns = 0;
        // Surviving a round rewards a choice of global action cards.
        G.phase = "reward";
        G.offerReason = `Round ${G.round - 1} survived`;
      } else {
        G.settlements = [];
        for (const e of G.edges) e.road = false;
        for (const t of G.tiles) t.level = 0;
        G.pool = G.startPool;
        G.round = 1;
        G.turn = 1;
        G.extraTurns = 0;
        G.globalHand = [];
        G.charter = false;
        G.current = -1;
        G.phase = "found";
      }
      if (justPressed && overResult) {
        G.selectedVertex = -1;
        G.picked = -1;
        G.swaps = 0;
        G.swapMarks = [];
        G.globalPicked = -1;
        G.globalTarget = -1;
      }
    } else if (justPressed && overCancel && pending === "selection") {
      // Play the current settlement's selected cards now.
      G.playQueue = [G.current];
    } else if (justPressed && overCancel) {
      // Cancel drops the selection; for Crop Rotation it keeps every card.
      G.selectedVertex = -1;
      G.picked = -1;
      G.swaps = 0;
      G.swapMarks = [];
      G.globalPicked = -1;
      G.globalTarget = -1;
    } else if (justPressed && overConfirm) {
      if (pending === "capital" && canFound[G.selectedVertex]) {
        G.settlements.push({
          vertex: G.selectedVertex,
          type: "",
          population: 5,
          baseYield: 10,
          mills: 0,
          granary: false,
          drawPile: [],
          hand: [],
          discard: [],
          toDraw: 5,
          policy: "Quota",
          selected: [],
          replan: false,
        });
        G.current = G.settlements.length - 1;
        G.selectedVertex = -1;
        // Founding a settlement, the capital included, rewards a choice of global action cards.
        G.phase = "reward";
        G.offerReason = "Capital founded";
      } else if (pending === "swap" && st && G.swapMarks.length > 0) {
        // Crop Rotation: discard the marked cards and draw as many replacements.
        for (const i of [...G.swapMarks].sort((a, b) => b - a)) st.discard.push(...st.hand.splice(i, 1));
        st.toDraw += G.swapMarks.length;
        st.selected = [];
        G.swaps = 0;
        G.swapMarks = [];
      } else if (pending === "global" && globalReason === "") {
        // Global action cards are used once and leave the global hand.
        if (globalName === "Survey") G.tiles[G.globalTarget].level += 1;
        if (globalName === "Charter") G.charter = true;
        if (globalName === "Overtime") G.extraTurns += 1;
        if (globalName === "Reform" && st) {
          st.hand.splice(G.globalTarget, 1);
          st.replan = true;
          G.picked = -1;
        }
        if (globalName === "Guild" && st) st.discard.push({ ...st.hand[G.globalTarget] });
        G.globalHand.splice(G.globalPicked, 1);
        G.globalPicked = -1;
        G.globalTarget = -1;
      } else if (pending === "found" && routeFound) {
        // Global action: found a settlement and build its road route; its deck comes from the hexes around its corner.
        G.pool -= foundTotal;
        G.charter = false;
        for (const i of route) G.edges[i].road = true;
        G.settlements.push({
          vertex: G.selectedVertex,
          type: "",
          population: 2,
          baseYield: 4,
          mills: 0,
          granary: false,
          drawPile: [],
          hand: [],
          discard: [],
          toDraw: 2,
          policy: "Quota",
          selected: [],
          replan: false,
        });
        G.current = G.settlements.length - 1;
        G.selectedVertex = -1;
        G.phase = "reward";
        G.offerReason = "Settlement founded";
      } else if ((pending === "" || pending === "selection") && G.phase === "play") {
        // End turn: every settlement plays its selected cards, then the turn resolves on the next frame.
        G.playQueue = G.settlements.map((s, i) => i);
        G.endTurnPending = true;
      }
    } else if (justPressed && G.phase === "play" && G.swaps === 0 && overGlobal >= 0) {
      // Tapping a global card selects it, and tapping it again deselects it; the Use button uses it.
      G.globalPicked = G.globalPicked === overGlobal ? -1 : overGlobal;
      G.globalTarget = -1;
      G.picked = -1;
      G.selectedVertex = -1;
    } else if (justPressed && G.phase === "play" && st && G.swaps === 0 && overPolicy >= 0) {
      // Local governance: switching a settlement's policy is free at any time and reselects its cards.
      st.policy = policyNames[overPolicy];
      st.replan = true;
    } else if (justPressed && G.phase === "play" && st && overCard >= 0) {
      if (G.swaps > 0) {
        // Crop Rotation: tapping marks or unmarks a card, up to the number allowed.
        if (G.swapMarks.includes(overCard)) G.swapMarks = G.swapMarks.filter((i) => i !== overCard);
        else if (G.swapMarks.length < G.swaps) G.swapMarks.push(overCard);
      } else if (globalName === "Reform" || globalName === "Guild") {
        // Reform and Guild target a card in the hand.
        G.globalTarget = G.globalTarget === overCard ? -1 : overCard;
      } else {
        // Tapping a card shows its details and adds it to or removes it from the selection; cards that cannot be played stay out.
        G.picked = overCard;
        if (st.selected.includes(overCard)) st.selected = st.selected.filter((i) => i !== overCard);
        else if (!reasons[st.hand[overCard].name]) st.selected.push(overCard);
        G.selectedVertex = -1;
        G.globalPicked = -1;
        G.globalTarget = -1;
      }
    } else if (justPressed && overMap && G.swaps === 0 && globalName === "Survey") {
      // Survey targets a hex.
      G.globalTarget = hoveredTile;
    } else if (justPressed && overMap && G.swaps === 0 && (G.phase === "found" || G.phase === "play")) {
      // A tap on a settlement shows its hand; a tap on an empty corner selects it for founding; elsewhere clears.
      const owner = G.settlements.findIndex((s) => s.vertex === hoveredVertex);
      if (owner >= 0) G.current = owner;
      G.selectedVertex = owner < 0 && hoveredVertex >= 0 && canFound[hoveredVertex] ? hoveredVertex : -1;
      G.picked = -1;
      G.globalPicked = -1;
      G.globalTarget = -1;
    }

    // Play the selected cards of every queued settlement. Crop Rotation needs the player's choices, so End turn skips it.
    for (const i of G.playQueue) {
      const s = G.settlements[i];
      let rotate = false;
      for (const h of [...s.selected].sort((a, b) => b - a)) {
        const card = s.hand[h];
        if (!card || (card.name === "Granary" && s.granary)) continue;
        if (card.name === "Crop Rotation") {
          if (G.endTurnPending) continue;
          rotate = true;
        }
        G.pool -= CARDS[card.name].cost;
        if (CARD_TERRAINS[card.name]) G.tiles[card.tile].level += 1;
        if (card.name === "Mill") s.mills += 1;
        if (card.name === "House") s.population += 1;
        if (card.name === "Granary") s.granary = true;
        s.hand.splice(h, 1);
        s.discard.push(card);
      }
      s.selected = [];
      if (i === G.current) G.picked = -1;
      if (rotate && i === G.current) G.swaps = Math.min(2, s.hand.length);
    }
    G.playQueue = [];

    // A new reward draws 3 different global cards at random.
    if (G.phase === "reward" && G.offer.length === 0) {
      const names = Object.keys(GLOBAL_CARDS);
      for (let j = names.length - 1; j > 0; j--) {
        const k = Math.floor(Math.random() * (j + 1));
        [names[j], names[k]] = [names[k], names[j]];
      }
      G.offer = names.slice(0, 3);
    }

    // New settlements build their deck from the hexes around them; every settlement draws the cards it is owed,
    // reshuffling its discard pile when the draw pile runs out.
    for (const s of G.settlements) {
      if (s.type === "") {
        const counts: Record<string, number> = {};
        s.discard = BASE_CARDS.map((name) => ({ name, tile: -1 }));
        for (const t of G.vertices[s.vertex].tiles) {
          s.discard.push(...TERRAIN_CARDS[G.tiles[t].terrain].map((name) => ({ name, tile: t })));
          const town = TOWN_TYPES[G.tiles[t].terrain];
          counts[town] = (counts[town] ?? 0) + 1;
        }
        s.type = Object.keys(counts).reduce((a, b) => (counts[b] > counts[a] ? b : a));
      }
      for (let i = 0; i < s.toDraw; i++) {
        if (s.drawPile.length === 0) {
          s.drawPile = s.discard;
          s.discard = [];
          for (let j = s.drawPile.length - 1; j > 0; j--) {
            const k = Math.floor(Math.random() * (j + 1));
            [s.drawPile[j], s.drawPile[k]] = [s.drawPile[k], s.drawPile[j]];
          }
        }
        const card = s.drawPile.pop();
        if (card) s.hand.push(card);
      }
      if (s.toDraw > 0) s.replan = true;
      s.toDraw = 0;
    }

    // Local governance: every settlement whose hand or policy changed selects its cards automatically.
    // A card is worth its yield gain per turn over the policy's horizon minus its cost: Quota counts the turns left
    // in this round, and Growth adds two more rounds. A development gains +1 per turn for every settlement around its hex.
    // Growth also adds Houses while the settlement stays in surplus, and a Granary while it has excess yield.
    const turnsLeft = G.turnsPerRound + G.extraTurns - G.turn + 1;
    G.settlements.forEach((s, i) => {
      if (!s.replan) return;
      s.replan = false;
      s.selected = [];
      if (s.policy === "Manual") return;
      const horizon = s.policy === "Growth" ? turnsLeft + 2 * G.turnsPerRound : turnsLeft;
      const around = G.vertices[s.vertex].tiles;
      let plainLevels = around.filter((t) => G.tiles[t].terrain === "plain").reduce((a, t) => a + G.tiles[t].level, 0);
      let surplus = (yields[i] ?? 0) - s.population;
      for (let h = 0; h < s.hand.length; h++) {
        const card = s.hand[h];
        if (!CARD_TERRAINS[card.name]) continue;
        const gain = G.settlements.filter((o) => G.vertices[o.vertex].tiles.includes(card.tile)).length;
        if (gain * horizon - CARDS[card.name].cost > 0) {
          s.selected.push(h);
          surplus += 1;
          if (G.tiles[card.tile].terrain === "plain") plainLevels += 1;
        }
      }
      for (let h = 0; h < s.hand.length; h++) {
        const name = s.hand[h].name;
        if (name === "Mill" && Math.floor(plainLevels / 3) * horizon - CARDS.Mill.cost > 0) s.selected.push(h);
        if (s.policy === "Growth" && name === "House" && surplus - 1 >= 1) {
          s.selected.push(h);
          surplus -= 1;
        }
        if (s.policy === "Growth" && name === "Granary" && !s.granary && surplus > 0 && !s.selected.some((x) => s.hand[x].name === "Granary")) s.selected.push(h);
      }
    });

    // The planned outcome of End turn: every settlement plays its selected cards, then yields are paid.
    const plannedLevels = G.tiles.map((t) => t.level);
    const plannedMills = G.settlements.map((s) => s.mills);
    const plannedPopulation = G.settlements.map((s) => s.population);
    let plannedCost = 0;
    G.settlements.forEach((s, i) => {
      for (const h of s.selected) {
        const card = s.hand[h];
        if (!card || card.name === "Crop Rotation") continue;
        plannedCost += CARDS[card.name].cost;
        if (CARD_TERRAINS[card.name]) plannedLevels[card.tile] += 1;
        if (card.name === "Mill") plannedMills[i] += 1;
        if (card.name === "House") plannedPopulation[i] += 1;
      }
    });
    const plannedNet = G.settlements.reduce((a, s, i) => {
      const around = G.vertices[s.vertex].tiles;
      const levels = around.reduce((b, t) => b + plannedLevels[t], 0);
      const plainLevels = around.filter((t) => G.tiles[t].terrain === "plain").reduce((b, t) => b + plannedLevels[t], 0);
      const linked = network[s.vertex] >= 0 ? networkSizes[network[s.vertex]] - 1 : 0;
      return a + s.baseYield + levels + plannedMills[i] * Math.floor(plainLevels / 3) + linked - plannedPopulation[i];
    }, 0);
    const plannedChange = plannedNet - plannedCost;

    // Draw the map: terrain hexes, then roads and the planned route, then corners and settlements.
    p.background(24, 32, 42);
    p.stroke(30);
    p.strokeWeight(1);
    for (let i = 0; i < G.tiles.length; i++) {
      const t = G.tiles[i];
      const x = cx + G.size * Math.sqrt(3) * (t.q + t.r / 2);
      const y = cy + G.size * 1.5 * t.r;
      const col = TERRAIN_COLORS[t.terrain];
      p.fill(col[0], col[1], col[2]);
      p.beginShape();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 180) * (60 * k - 30);
        p.vertex(x + G.size * Math.cos(a), y + G.size * Math.sin(a));
      }
      p.endShape(p.CLOSE);
    }

    // Development levels at hex centres, and an outline on the hex the picked production card would develop.
    // While Survey is picked, the hexes it may target are outlined faintly in violet and its target brightly.
    const pickedCard = st && G.picked >= 0 && G.picked < st.hand.length ? st.hand[G.picked] : null;
    const pickedTarget = pickedCard && CARD_TERRAINS[pickedCard.name] ? pickedCard.tile : -1;
    const surveying = G.phase === "play" && G.globalPicked >= 0 && G.globalHand[G.globalPicked] === "Survey";
    for (let i = 0; i < G.tiles.length; i++) {
      const t = G.tiles[i];
      const x = cx + G.size * Math.sqrt(3) * (t.q + t.r / 2);
      const y = cy + G.size * 1.5 * t.r;
      if (i === pickedTarget || (surveying && settlementsAround[i] > 0)) {
        p.noFill();
        if (!surveying) p.stroke(255, 225, 120);
        else if (i === G.globalTarget) p.stroke(200, 160, 255);
        else p.stroke(200, 160, 255, 90);
        p.strokeWeight(3);
        p.beginShape();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 180) * (60 * k - 30);
          p.vertex(x + G.size * 0.92 * Math.cos(a), y + G.size * 0.92 * Math.sin(a));
        }
        p.endShape(p.CLOSE);
      }
      if (t.level > 0) {
        p.noStroke();
        p.fill(0, 0, 0, 150);
        p.circle(x, y, G.size * 0.8);
        p.fill(255, 225, 120);
        p.textSize(12);
        p.textAlign(p.CENTER, p.CENTER);
        p.text(`+${t.level}`, x, y);
      }
    }

    for (let i = 0; i < G.edges.length; i++) {
      const e = G.edges[i];
      const ax = cx + G.size * G.vertices[e.a].x;
      const ay = cy + G.size * G.vertices[e.a].y;
      const ex = cx + G.size * G.vertices[e.b].x;
      const ey = cy + G.size * G.vertices[e.b].y;
      if (e.road) {
        p.stroke(60, 40, 20);
        p.strokeWeight(7);
        p.line(ax, ay, ex, ey);
        p.stroke(222, 190, 130);
        p.strokeWeight(4);
        p.line(ax, ay, ex, ey);
      } else if (route.includes(i)) {
        // The road segments that founding on the selected corner would build.
        p.stroke(255, 255, 255, 220);
        p.strokeWeight(4);
        p.line(ax, ay, ex, ey);
      }
    }

    // Corners where a settlement could be founded.
    p.noStroke();
    for (let i = 0; i < G.vertices.length; i++) {
      if (!canFound[i] || (G.phase !== "found" && G.phase !== "play")) continue;
      const x = cx + G.size * G.vertices[i].x;
      const y = cy + G.size * G.vertices[i].y;
      const focus = i === hoveredVertex || i === G.selectedVertex;
      p.fill(255, 255, 255, focus ? 255 : 110);
      p.circle(x, y, focus ? 12 : 5);
    }

    for (let i = 0; i < G.settlements.length; i++) {
      const s = G.settlements[i];
      const x = cx + G.size * G.vertices[s.vertex].x;
      const y = cy + G.size * G.vertices[s.vertex].y;
      if (i === G.current) {
        p.noFill();
        p.stroke(255);
        p.strokeWeight(3);
        p.circle(x, y, 28);
      }
      p.noStroke();
      p.fill(i === 0 ? 205 : 235, i === 0 ? 160 : 225, i === 0 ? 70 : 200);
      p.rect(x - 8, y - 3, 16, 11);
      p.triangle(x - 11, y - 3, x + 11, y - 3, x, y - 13);
      // Population inside the house, yield per turn in green below it.
      p.fill(30);
      p.textSize(10);
      p.textAlign(p.CENTER, p.CENTER);
      p.text(`${s.population}`, x, y + 3);
      p.fill(0, 0, 0, 160);
      p.rect(x - 11, y + 10, 22, 12, 3);
      p.fill(130, 230, 150);
      p.text(`${yields[i] ?? 0}`, x, y + 16);
    }
    const cur = G.current >= 0 ? G.settlements[G.current] : null;

    // The corner being previewed: hovered while choosing the capital, selected afterwards.
    // Its surrounding terrain and the deck a settlement there would get.
    const previewVertex = G.selectedVertex >= 0 ? G.selectedVertex : G.phase === "found" ? hoveredVertex : -1;
    const infoVertex = previewVertex >= 0 ? previewVertex : cur ? cur.vertex : -1;
    const infoTerrains = infoVertex >= 0 ? G.vertices[infoVertex].tiles.map((t) => G.tiles[t].terrain).join(", ") : "";
    const deck: Record<string, number> = {};
    if (previewVertex >= 0) {
      for (const c of [...BASE_CARDS, ...G.vertices[previewVertex].tiles.flatMap((t) => TERRAIN_CARDS[G.tiles[t].terrain])]) deck[c] = (deck[c] ?? 0) + 1;
    }
    const deckText = Object.entries(deck).map(([c, n]) => `${c} ×${n}`).join(", ");

    // Map info line.
    p.noStroke();
    p.fill(225);
    p.textSize(14);
    p.textAlign(p.LEFT, p.TOP);
    let info = "";
    if (G.phase === "found") info = previewVertex >= 0 ? `Corner touching ${infoTerrains}` : "Choose a corner for your capital.";
    else if (G.selectedVertex >= 0) info = `Corner touching ${infoTerrains}`;
    else if (cur) info = `${G.current === 0 ? "Capital, " : ""}${cur.type}: pop ${cur.population}, yield ${yields[G.current] ?? 0} per turn`;
    p.text(info, mapX + 12, mapY + 8, mapW - 24, 22);

    // Global hand: violet cards in the map's top-right corner, with empty slots showing the room left.
    for (let i = 0; i < GLOBAL_HAND_SIZE; i++) {
      const x = slotsX + i * (slotW + 6);
      const name = G.globalHand[i] ?? "";
      if (name === "") {
        p.noFill();
        p.stroke(255, 255, 255, 50);
        p.strokeWeight(1);
        p.rect(x, slotsY, slotW, slotH, 6);
        continue;
      }
      const y = slotsY + (i === G.globalPicked ? 6 : 0);
      if (i === G.globalPicked) {
        p.stroke(255);
        p.strokeWeight(2);
      } else {
        p.noStroke();
      }
      p.fill(92, 64, 150);
      p.rect(x, y, slotW, slotH, 6);
      p.noStroke();
      p.fill(240, 230, 255);
      p.textSize(10);
      p.textAlign(p.CENTER, p.CENTER);
      p.text(name, x + slotW / 2, y + slotH / 2);
    }

    // Draw the hand area.
    p.fill(19, 26, 36);
    p.rect(mapX, handY, mapW, p.height - handY);

    // Details line: what the selection would do, or what to do next.
    let details = "Tap a settlement for its hand, or a corner to found a new one.";
    if (cur) details = `${POLICIES[cur.policy]} Tap cards to change the selection; End turn plays every settlement's selected cards.`;
    if (G.phase === "found") {
      details = "Tap a land corner to preview it as your capital. Its deck comes from the hexes around it.";
      if (G.selectedVertex >= 0) details = `Found your capital here, free. Deck: ${deckText}.`;
      else if (previewVertex >= 0) details = `Deck here: ${deckText}.`;
    } else if (G.swaps > 0) {
      details = `Crop Rotation: tap up to ${G.swaps} card${G.swaps > 1 ? "s" : ""} to mark them, then press Swap, or Keep all.`;
    } else if (G.globalPicked >= 0 && G.globalPicked < G.globalHand.length) {
      const name = G.globalHand[G.globalPicked];
      let target = "";
      if (name === "Survey" && G.globalTarget >= 0 && G.globalTarget < G.tiles.length) target = ` Target: ${G.tiles[G.globalTarget].terrain}, level ${G.tiles[G.globalTarget].level}, around ${settlementsAround[G.globalTarget]} settlement${settlementsAround[G.globalTarget] === 1 ? "" : "s"}.`;
      if ((name === "Reform" || name === "Guild") && cur && G.globalTarget >= 0 && G.globalTarget < cur.hand.length) target = ` Target: ${cur.hand[G.globalTarget].name}.`;
      details = `${name} (global, one use): ${GLOBAL_CARDS[name].text}${target}${globalReason ? ` ${globalReason}` : ""}`;
    } else if (G.selectedVertex >= 0) {
      if (!routeFound) details = "No land route reaches a settlement from here.";
      else details = `Found here for ${G.charter ? "0 with your Charter" : FOUND_COST}, plus ${newSegments} road segment${newSegments === 1 ? "" : "s"} at ${roadCost} each to the nearest settlement: ${foundTotal}. Deck: ${deckText}.`;
    } else if (cur && G.picked >= 0 && G.picked < cur.hand.length) {
      const name = cur.hand[G.picked].name;
      const target = CARD_TERRAINS[name] ? cur.hand[G.picked].tile : -1;
      const where = target >= 0 ? ` Source: the outlined ${G.tiles[target].terrain}, level ${G.tiles[target].level}, around ${settlementsAround[target]} settlement${settlementsAround[target] === 1 ? "" : "s"}.` : "";
      const status = reasons[name] ? ` ${reasons[name]}` : cur.selected.includes(G.picked) ? " Selected." : " Not selected.";
      details = `${name}, cost ${CARDS[name].cost}: ${CARDS[name].text}${where}${status}`;
    } else if (cur && cur.hand.length === 0) {
      details = "No cards left in this settlement's hand this turn.";
    }
    p.fill(205);
    p.textSize(12);
    p.textAlign(p.LEFT, p.TOP);
    p.text(details, mapX + 12, detailsY, mapW - 24, 48);

    if (cur) {
      // Lay the cards out again, because this frame's update may have changed the hand.
      const shownSize = cur.hand.length;
      const shownW = Math.min(80, (mapW - 24 - (shownSize - 1) * gap) / Math.max(1, shownSize));
      const shownX = mapX + (mapW - (shownSize * shownW + (shownSize - 1) * gap)) / 2;
      for (let i = 0; i < shownSize; i++) {
        const name = cur.hand[i].name;
        const blocked = !!reasons[name];
        // Production cards show an arrow toward their source hex, its terrain, and its level.
        let short = CARDS[name].short;
        if (CARD_TERRAINS[name]) {
          const t = G.tiles[cur.hand[i].tile];
          const v = G.vertices[cur.vertex];
          const angle = (Math.atan2(1.5 * t.r - v.y, Math.sqrt(3) * (t.q + t.r / 2) - v.x) * 180) / Math.PI;
          let arrow = "";
          let bestDiff = 360;
          for (const [a, glyph] of ARROWS) {
            const diff = Math.abs(((angle - a + 540) % 360) - 180);
            if (diff < bestDiff) {
              bestDiff = diff;
              arrow = glyph;
            }
          }
          short = `${arrow} ${t.terrain}, level ${t.level}`;
        }
        const x = shownX + i * (shownW + gap);
        // Raise selected cards (green outline), cards marked for Crop Rotation, and a global card's target card.
        // The card whose details are shown has a thin white outline, and the card under the pointer lifts slightly.
        const marked = G.swaps > 0 && G.swapMarks.includes(i);
        const chosen = G.swaps === 0 && cur.selected.includes(i);
        const globalCardTarget = G.globalPicked >= 0 && (G.globalHand[G.globalPicked] === "Reform" || G.globalHand[G.globalPicked] === "Guild") && i === G.globalTarget;
        const y = cardsY + (chosen || marked || globalCardTarget ? -10 : i === overCard ? -4 : 0);
        if (globalCardTarget) {
          p.stroke(200, 160, 255);
          p.strokeWeight(3);
        } else if (marked) {
          p.stroke(90, 170, 250);
          p.strokeWeight(3);
        } else if (G.swaps > 0) {
          p.stroke(90, 170, 250, 110);
          p.strokeWeight(1);
        } else if (chosen) {
          p.stroke(110, 210, 130);
          p.strokeWeight(3);
        } else if (i === G.picked) {
          p.stroke(255);
          p.strokeWeight(1);
        } else {
          p.noStroke();
        }
        if (blocked) p.fill(150, 146, 138);
        else p.fill(238, 228, 204);
        p.rect(x, y, shownW, cardH, 8);
        p.noStroke();
        p.fill(blocked ? 170 : 230, blocked ? 150 : 180, blocked ? 110 : 60);
        p.circle(x + 14, y + 14, 22);
        p.fill(40);
        p.textSize(13);
        p.textAlign(p.CENTER, p.CENTER);
        p.text(`${CARDS[name].cost}`, x + 14, y + 14);
        p.textAlign(p.CENTER, p.TOP);
        p.text(name, x + 4, y + 30, shownW - 8, 36);
        p.fill(blocked ? 60 : 80);
        p.textSize(11);
        p.text(short, x + 5, y + 68, shownW - 10, cardH - 72);
      }
    }
    p.noStroke();
    p.fill(120);
    p.textSize(11);
    p.textAlign(p.LEFT, p.BOTTOM);
    p.text(`build ${BUILD_ID}`, mapX + 10, p.height - 4);
    if (cur) {
      p.textAlign(p.RIGHT, p.BOTTOM);
      p.fill(160);
      p.text(`Deck ${cur.drawPile.length}  Discard ${cur.discard.length}`, p.width - 10, p.height - 4);
    }

    // Draw the panel.
    p.fill(32, 40, 54);
    p.rect(0, 0, panelW, panelH);

    // Quota block: one bar layers the yield held now (solid blue), the yield after the next End turn (light green,
    // or red where the next turn loses yield), and the quota (a red marker). The labels above use the same colours.
    // "Next turn" is the planned outcome of End turn, after every settlement plays its selected cards.
    const met = G.pool >= G.quota;
    const nextPool = G.pool + plannedChange;
    p.fill(18, 24, 34);
    p.rect(bx, quotaY, bw, quotaH, 10);
    p.fill(170);
    p.textSize(13);
    p.textAlign(p.LEFT, p.TOP);
    p.text(`ROUND ${G.round}: YIELD HELD`, bx + 16, quotaY + 10);
    p.textAlign(p.RIGHT, p.TOP);
    if (met) p.fill(110, 210, 130);
    else p.fill(240, 140, 120);
    p.text(met ? "Quota met" : `${G.quota - G.pool} short`, bx + bw - 12, quotaY + 10);
    if (met) p.fill(110, 210, 130);
    else p.fill(90, 170, 250);
    p.textSize(32);
    p.textAlign(p.LEFT, p.TOP);
    p.text(`${G.pool}`, bx + 16, quotaY + 28);
    p.textSize(14);
    p.textAlign(p.RIGHT, p.TOP);
    if (plannedChange >= 0) p.fill(110, 210, 130);
    else p.fill(240, 140, 120);
    p.text(`Next turn ${nextPool} (${plannedChange >= 0 ? "+" : ""}${plannedChange})`, bx + bw - 12, quotaY + 30);
    p.fill(240, 110, 90);
    p.text(`Quota ${G.quota} by turn ${G.turnsPerRound + G.extraTurns}`, bx + bw - 12, quotaY + 48);

    // The bar's scale leaves room past the larger of the quota and the yield, so overshooting stays visible.
    const barX = bx + 16;
    const barW = bw - 32;
    const barY = quotaY + 76;
    const barH = 14;
    const scale = Math.max(G.quota, G.pool, nextPool, 1) * 1.12;
    const heldW = barW * Math.max(0, Math.min(1, G.pool / scale));
    const nextW = barW * Math.max(0, Math.min(1, nextPool / scale));
    p.fill(45, 55, 72);
    p.rect(barX, barY, barW, barH, 4);
    if (nextW > heldW) {
      p.fill(110, 210, 130, 140);
      p.rect(barX, barY, nextW, barH, 4);
    }
    if (met) p.fill(110, 210, 130);
    else p.fill(90, 170, 250);
    p.rect(barX, barY, heldW, barH, 4);
    if (nextW < heldW) {
      p.fill(240, 96, 78, 170);
      p.rect(barX + nextW, barY, heldW - nextW, barH);
    }
    const quotaX = barX + barW * (G.quota / scale);
    p.stroke(240, 96, 78);
    p.strokeWeight(3);
    p.line(quotaX, barY - 5, quotaX, barY + barH + 5);
    p.noStroke();

    // Stats row: turn, round, and the number of settlements.
    const cellW = (bw - 16) / 3;
    const cells = [
      ["TURN", `${G.turn}/${G.turnsPerRound + G.extraTurns}`],
      ["ROUND", `${G.round}`],
      ["SETTLEMENTS", `${G.settlements.length}`],
    ];
    for (let i = 0; i < cells.length; i++) {
      const x = bx + i * (cellW + 8);
      p.fill(18, 24, 34);
      p.rect(x, statsY, cellW, 56, 10);
      p.fill(170);
      p.textSize(12);
      p.textAlign(p.CENTER, p.TOP);
      p.text(cells[i][0], x + cellW / 2, statsY + 8);
      p.fill(235);
      p.textSize(22);
      p.text(cells[i][1], x + cellW / 2, statsY + 24);
    }

    // Local policy selector for the current settlement; the active policy is filled green.
    if (cur && G.phase === "play") {
      p.textSize(13);
      p.textAlign(p.CENTER, p.CENTER);
      for (let i = 0; i < policyNames.length; i++) {
        const x = policyX + i * (segmentW + 6);
        const active = cur.policy === policyNames[i];
        if (active) p.fill(110, 210, 130);
        else p.fill(45, 55, 72);
        p.rect(x, policyY, segmentW, policyH, 8);
        p.fill(active ? 20 : 200);
        p.text(policyNames[i], x + segmentW / 2, policyY + policyH / 2);
      }
    }

    // Action row, laid out again for this frame's state: Cancel and a confirm button that names the action and its cost
    // while something waits for confirmation, End turn otherwise. Large touch targets that darken while pressed.
    let pendingNow = "";
    if (G.phase === "found" && G.selectedVertex >= 0) pendingNow = "capital";
    else if (G.phase === "play" && G.swaps > 0) pendingNow = "swap";
    else if (G.phase === "play" && G.globalPicked >= 0 && G.globalPicked < G.globalHand.length) pendingNow = "global";
    else if (G.phase === "play" && G.selectedVertex >= 0) pendingNow = "found";
    else if (G.phase === "play" && cur && cur.selected.length > 0) pendingNow = "selection";
    let confirmLabel = `End turn  ${plannedChange >= 0 ? "+" : ""}${plannedChange}`;
    let confirmOk = G.phase === "play";
    let cancelLabel = "Cancel";
    if (G.phase === "found") confirmLabel = "Choose a corner first";
    if (pendingNow === "capital") {
      confirmLabel = "Found capital here";
      confirmOk = true;
    } else if (pendingNow === "swap") {
      confirmLabel = `Swap ${G.swapMarks.length}`;
      confirmOk = G.swapMarks.length > 0;
      cancelLabel = "Keep all";
    } else if (pendingNow === "global") {
      confirmLabel = `Use ${G.globalHand[G.globalPicked]}`;
      confirmOk = globalReason === "" && globalName === G.globalHand[G.globalPicked];
    } else if (pendingNow === "selection" && cur) {
      // Play the current settlement's selection now, or end the turn, which plays every settlement's selection.
      const cost = cur.selected.reduce((a, h) => a + (cur.hand[h] ? CARDS[cur.hand[h].name].cost : 0), 0);
      cancelLabel = `Play ${cur.selected.length}${cost > 0 ? `  −${cost}` : ""}`;
    } else if (pendingNow === "found") {
      confirmLabel = `Found settlement  −${foundTotal}`;
      confirmOk = routeFound;
    }
    const shownCancelW = pendingNow === "selection" ? rowW * 0.42 : pendingNow !== "" ? rowW * 0.34 : 0;
    const shownConfirmX = pendingNow !== "" ? rowX + shownCancelW + 8 : rowX;
    const shownConfirmW = rowW - (shownConfirmX - rowX);
    p.textSize(17);
    p.textAlign(p.CENTER, p.CENTER);
    if (pendingNow !== "") {
      if (pendingNow === "selection") p.fill(overCancel && p.mouseIsPressed ? 50 : 66, overCancel && p.mouseIsPressed ? 110 : 140, overCancel && p.mouseIsPressed ? 70 : 90);
      else p.fill(overCancel && p.mouseIsPressed ? 48 : 64, overCancel && p.mouseIsPressed ? 54 : 72, overCancel && p.mouseIsPressed ? 66 : 88);
      p.rect(rowX, rowY, shownCancelW, rowH, 10);
      p.fill(225);
      p.text(cancelLabel, rowX + shownCancelW / 2, rowY + rowH / 2);
    }
    if (!confirmOk) p.fill(60, 66, 78);
    else if (overConfirm && p.mouseIsPressed) p.fill(36, 92, 170);
    else p.fill(52, 120, 210);
    p.rect(shownConfirmX, rowY, shownConfirmW, rowH, 10);
    p.fill(confirmOk ? 255 : 150);
    p.text(confirmLabel, shownConfirmX + shownConfirmW / 2, rowY + rowH / 2);

    // Round result: dim the screen and state the outcome in words as well as colour, with a button to go on.
    if (G.phase === "met" || G.phase === "missed") {
      const w = boxW;
      const h = boxH;
      const x = boxX;
      const y = boxY;
      p.fill(0, 0, 0, 150);
      p.rect(0, 0, p.width, p.height);
      p.fill(32, 40, 54);
      p.rect(x, y, w, h, 12);
      p.textAlign(p.CENTER, p.TOP);
      if (G.phase === "met") p.fill(110, 210, 130);
      else p.fill(240, 96, 78);
      p.textSize(24);
      p.text(G.phase === "met" ? "Quota met" : "Quota missed", x + w / 2, y + 18);
      p.fill(225);
      p.textSize(15);
      p.text(`Held ${G.pool} of ${G.quota}.`, x + w / 2, y + 56);
      if (G.phase === "met") {
        const before = G.settlements.reduce((a, s) => a + s.population, 0);
        const after = G.settlements.reduce((a, s, i) => a + (nets[i] > 0 ? s.population + (s.granary ? 2 : 1) : nets[i] < 0 ? Math.max(1, s.population - 1) : s.population), 0);
        p.text(`Surplus ${G.pool - G.quota} carries over.`, x + w / 2, y + 78);
        p.text(`Total population ${before} → ${after}.`, x + w / 2, y + 100);
      } else {
        p.text("The game is over.", x + w / 2, y + 78);
      }
      if (overResult && p.mouseIsPressed) p.fill(36, 92, 170);
      else p.fill(52, 120, 210);
      p.rect(resultX, resultY, resultW, resultH, 10);
      p.fill(255);
      p.textSize(17);
      p.textAlign(p.CENTER, p.CENTER);
      p.text(G.phase === "met" ? "Continue" : "Restart", resultX + resultW / 2, resultY + resultH / 2);
    }

    // Reward: dim the screen and offer up to 3 global cards; select one and Take it, or Skip.
    if (G.phase === "reward") {
      p.fill(0, 0, 0, 150);
      p.rect(0, 0, p.width, p.height);
      p.fill(32, 40, 54);
      p.rect(rewardX, rewardY, rewardW, rewardH, 12);
      p.fill(225);
      p.textSize(17);
      p.textAlign(p.CENTER, p.TOP);
      p.text(`${G.offerReason}: choose a global card`, rewardX + rewardW / 2, rewardY + 16);
      for (let i = 0; i < G.offer.length; i++) {
        const name = G.offer[i];
        const x = rewardX + 20 + i * (offerW + 8);
        const y = offerY + (i === G.offerPicked ? -6 : 0);
        if (i === G.offerPicked) {
          p.stroke(255);
          p.strokeWeight(2);
        } else {
          p.noStroke();
        }
        p.fill(92, 64, 150);
        p.rect(x, y, offerW, offerH, 8);
        p.noStroke();
        p.fill(240, 230, 255);
        p.textSize(14);
        p.textAlign(p.CENTER, p.TOP);
        p.text(name, x + 4, y + 12, offerW - 8, 20);
        p.textSize(11);
        p.text(GLOBAL_CARDS[name].text, x + 6, y + 40, offerW - 12, offerH - 46);
      }
      const full = G.globalHand.length >= GLOBAL_HAND_SIZE;
      const takeOk = G.offerPicked >= 0 && !full;
      p.textSize(16);
      p.textAlign(p.CENTER, p.CENTER);
      p.fill(overSkip && p.mouseIsPressed ? 48 : 64, overSkip && p.mouseIsPressed ? 54 : 72, overSkip && p.mouseIsPressed ? 66 : 88);
      p.rect(skipX, choiceY, skipW, choiceH, 10);
      p.fill(225);
      p.text("Skip", skipX + skipW / 2, choiceY + choiceH / 2);
      if (!takeOk) p.fill(60, 66, 78);
      else if (overTake && p.mouseIsPressed) p.fill(36, 92, 170);
      else p.fill(52, 120, 210);
      p.rect(takeX, choiceY, takeW, choiceH, 10);
      p.fill(takeOk ? 255 : 150);
      p.text(full ? "Global hand full" : G.offerPicked >= 0 ? `Take ${G.offer[G.offerPicked]}` : "Select a card", takeX + takeW / 2, choiceY + choiceH / 2);
    }
  };
});
