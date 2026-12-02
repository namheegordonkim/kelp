import p5 from "p5";

declare const BUILD_ID: string;

// Card definitions. Playing a card pays its cost from the global pool immediately.
const CARDS: Record<string, { cost: number; short: string; text: string }> = {
  Farm: { cost: 2, short: "Develop a plain", text: "Develops the plain this card came from by 1 level: every settlement around that plain gains +1 yield per turn." },
  Fish: { cost: 2, short: "Develop water", text: "Develops the lake or sea hex this card came from by 1 level: every settlement around it gains +1 yield per turn." },
  Mine: { cost: 2, short: "Develop a mountain", text: "Develops the mountain this card came from by 1 level: every settlement around it gains +1 yield per turn." },
  Lumber: { cost: 2, short: "Develop a forest", text: "Develops the forest this card came from by 1 level: every settlement around it gains +1 yield per turn." },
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
  }[],
  current: -1,
  selectedVertex: -1,
  picked: -1,
  swaps: 0,
  wasPressed: false,
  phase: "found" as "found" | "play" | "met" | "missed",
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
    const foundTotal = FOUND_COST + newSegments * roadCost;

    const st = G.current >= 0 ? G.settlements[G.current] : null;
    const reasons: Record<string, string> = {
      Granary: st && st.granary ? "This settlement already has a Granary." : "",
    };

    // Layout: a side panel in landscape, as in Balatro, and a top panel in portrait.
    // The hand sits along the bottom of the remaining area, and the map gets the rest.
    const landscape = p.width > p.height;
    const panelW = landscape ? Math.min(320, p.width * 0.4) : p.width;
    const panelH = landscape ? p.height : 316;
    const mapX = landscape ? panelW : 0;
    const mapY = landscape ? 0 : panelH;
    const mapW = p.width - mapX;
    const handH = 190;
    const handY = p.height - handH;
    // The top 30 pixels of the map area hold the info line, so the hexes sit below it.
    const mapH = handY - mapY - 30;
    const cx = mapX + mapW / 2;
    const cy = mapY + 30 + mapH / 2;
    G.size = Math.min((mapW * 0.92) / ((2 * G.radius + 1) * Math.sqrt(3)), (mapH * 0.92) / (3 * G.radius + 2));

    // Panel blocks, stacked top to bottom: quota, yield held, stats, and the End turn button.
    const pad = 12;
    const bx = pad;
    const bw = panelW - 2 * pad;
    const quotaY = pad;
    const yieldY = quotaY + 70 + 10;
    const statsY = yieldY + 84 + 10;
    const buttonY = statsY + 56 + 10;
    const buttonH = 52;

    // Hand area: a details line, then either the current settlement's cards or a global action button.
    const showAction = G.phase === "play" && G.selectedVertex >= 0;
    const handSize = st && !showAction ? st.hand.length : 0;
    const gap = 8;
    const cardH = 110;
    const cardW = Math.min(80, (mapW - 24 - (handSize - 1) * gap) / Math.max(1, handSize));
    const cardsX = mapX + (mapW - (handSize * cardW + (handSize - 1) * gap)) / 2;
    const cardsY = handY + 62;
    const actionW = Math.min(260, mapW - 24);
    const actionX = mapX + (mapW - actionW) / 2;
    const actionY = cardsY + 20;
    const actionH = 52;

    // Input: poll the pointer and act only on the frame it goes down.
    const justPressed = p.mouseIsPressed && !G.wasPressed;
    G.wasPressed = p.mouseIsPressed;
    const overButton = p.mouseX >= bx && p.mouseX <= bx + bw && p.mouseY >= buttonY && p.mouseY <= buttonY + buttonH;
    const overAction = showAction && p.mouseX >= actionX && p.mouseX <= actionX + actionW && p.mouseY >= actionY && p.mouseY <= actionY + actionH;
    const overMap = p.mouseX >= mapX && p.mouseY >= mapY && p.mouseY < handY;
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

    // Update.
    if (justPressed && (G.phase === "met" || G.phase === "missed")) {
      if (G.phase === "met") {
        // The quota is paid and the surplus carries over; each settlement grows with excess yield and shrinks with a shortfall.
        G.pool -= G.quota;
        G.settlements.forEach((s, i) => {
          if (nets[i] > 0) s.population += s.granary ? 2 : 1;
          else if (nets[i] < 0) s.population = Math.max(1, s.population - 1);
          s.toDraw = s.population;
        });
        G.round += 1;
        G.turn = 1;
        G.phase = "play";
      } else {
        G.settlements = [];
        for (const e of G.edges) e.road = false;
        for (const t of G.tiles) t.level = 0;
        G.pool = G.startPool;
        G.round = 1;
        G.turn = 1;
        G.current = -1;
        G.phase = "found";
      }
      G.selectedVertex = -1;
      G.picked = -1;
      G.swaps = 0;
    } else if (justPressed && G.phase === "found" && hoveredVertex >= 0 && canFound[hoveredVertex]) {
      G.settlements.push({
        vertex: hoveredVertex,
        type: "",
        population: 5,
        baseYield: 10,
        mills: 0,
        granary: false,
        drawPile: [],
        hand: [],
        discard: [],
        toDraw: 5,
      });
      G.current = G.settlements.length - 1;
      G.phase = "play";
    } else if (justPressed && G.phase === "play" && overButton) {
      if (G.swaps > 0) {
        G.swaps = 0;
      } else {
        G.pool += totalNet;
        for (const s of G.settlements) {
          s.discard.push(...s.hand);
          s.hand = [];
        }
        G.picked = -1;
        if (G.turn < G.turnsPerRound) {
          G.turn += 1;
          for (const s of G.settlements) s.toDraw = s.population;
        } else {
          G.phase = G.pool >= G.quota ? "met" : "missed";
        }
      }
    } else if (justPressed && overAction && routeFound) {
      // Global action: found a settlement and build its road route; its deck comes from the hexes around its corner.
      G.pool -= foundTotal;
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
      });
      G.current = G.settlements.length - 1;
      G.selectedVertex = -1;
    } else if (justPressed && G.phase === "play" && st && overCard >= 0) {
      if (G.swaps > 0) {
        // Crop Rotation: discard the tapped card and draw a replacement.
        st.discard.push(...st.hand.splice(overCard, 1));
        st.toDraw += 1;
        G.swaps -= 1;
        G.picked = -1;
      } else if (G.picked !== overCard) {
        // The first tap picks a card and shows its details; a second tap plays it.
        G.picked = overCard;
      } else if (!reasons[st.hand[overCard].name]) {
        const card = st.hand[overCard];
        G.pool -= CARDS[card.name].cost;
        if (CARD_TERRAINS[card.name]) G.tiles[card.tile].level += 1;
        if (card.name === "Mill") st.mills += 1;
        if (card.name === "House") st.population += 1;
        if (card.name === "Granary") st.granary = true;
        st.hand.splice(overCard, 1);
        st.discard.push(card);
        if (card.name === "Crop Rotation") G.swaps = Math.min(2, st.hand.length);
        G.picked = -1;
      }
    } else if (justPressed && G.phase === "play" && hoveredVertex >= 0) {
      // A tap on a settlement shows its hand; a tap on an empty corner previews founding there.
      const owner = G.settlements.findIndex((s) => s.vertex === hoveredVertex);
      if (owner >= 0) G.current = owner;
      G.selectedVertex = owner >= 0 ? -1 : hoveredVertex;
      G.picked = -1;
      G.swaps = 0;
    } else if (justPressed && G.phase === "play" && overMap) {
      G.selectedVertex = -1;
      G.picked = -1;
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
      s.toDraw = 0;
    }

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
    const pickedCard = st && G.picked >= 0 && G.picked < st.hand.length ? st.hand[G.picked] : null;
    const pickedTarget = pickedCard && CARD_TERRAINS[pickedCard.name] ? pickedCard.tile : -1;
    for (let i = 0; i < G.tiles.length; i++) {
      const t = G.tiles[i];
      const x = cx + G.size * Math.sqrt(3) * (t.q + t.r / 2);
      const y = cy + G.size * 1.5 * t.r;
      if (i === pickedTarget) {
        p.noFill();
        p.stroke(255, 225, 120);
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
    const previewVertex = G.phase === "found" ? hoveredVertex : G.selectedVertex;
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
    if (G.phase === "found") info = hoveredVertex >= 0 ? `Corner touching ${infoTerrains}` : "Choose a corner for your capital.";
    else if (G.selectedVertex >= 0) info = `Corner touching ${infoTerrains}`;
    else if (cur) info = `${G.current === 0 ? "Capital, " : ""}${cur.type}: pop ${cur.population}, yield ${yields[G.current] ?? 0} per turn`;
    p.text(info, mapX + 12, mapY + 8, mapW - 24, 22);

    // Draw the hand area.
    p.fill(19, 26, 36);
    p.rect(mapX, handY, mapW, handH);

    // Details line: what the picked card does, what a global action here would do, or what to do next.
    let details = "Tap a card to see it, again to play it. Tap a settlement for its hand, or a corner to found a new one.";
    let actionLabel = "";
    let actionOk = false;
    if (G.phase === "found") {
      details = "Tap a land corner where hexes meet to found your capital. Its deck comes from the hexes around it.";
      if (hoveredVertex >= 0) details = `Deck here: ${deckText}.`;
    } else if (G.swaps > 0) {
      details = `Crop Rotation: tap up to ${G.swaps} more card${G.swaps > 1 ? "s" : ""} to swap, or press Keep the rest.`;
    } else if (G.selectedVertex >= 0) {
      const v = G.selectedVertex;
      actionLabel = `Found settlement  −${foundTotal}`;
      actionOk = routeFound;
      if (!G.vertices[v].tiles.some((t) => G.tiles[t].terrain !== "sea")) details = "Settlements need at least one land hex.";
      else if (!routeFound) details = "No land route reaches a settlement from here.";
      else details = `Found here for ${FOUND_COST}, plus ${newSegments} road segment${newSegments === 1 ? "" : "s"} at ${roadCost} each to the nearest settlement: ${foundTotal}. Deck: ${deckText}.`;
    } else if (cur && G.picked >= 0 && G.picked < cur.hand.length) {
      const name = cur.hand[G.picked].name;
      const target = CARD_TERRAINS[name] ? cur.hand[G.picked].tile : -1;
      const where = target >= 0 ? ` Source: the outlined ${G.tiles[target].terrain}, level ${G.tiles[target].level}, around ${settlementsAround[target]} settlement${settlementsAround[target] === 1 ? "" : "s"}.` : "";
      details = `${name}, cost ${CARDS[name].cost}: ${CARDS[name].text}${where} ${reasons[name] ? reasons[name] : "Tap again to play."}`;
    } else if (cur && cur.hand.length === 0) {
      details = "No cards left in this settlement's hand this turn.";
    }
    p.fill(205);
    p.textSize(12);
    p.textAlign(p.LEFT, p.TOP);
    // Founding previews have no cards below them, so their text may use more lines.
    p.text(details, mapX + 12, handY + 6, mapW - 24, actionLabel !== "" ? 70 : 48);

    if (actionLabel !== "") {
      if (!actionOk) p.fill(60, 66, 78);
      else if (overAction && p.mouseIsPressed) p.fill(160, 120, 40);
      else p.fill(205, 160, 70);
      p.rect(actionX, actionY, actionW, actionH, 10);
      p.fill(actionOk ? 30 : 150);
      p.textSize(18);
      p.textAlign(p.CENTER, p.CENTER);
      p.text(actionLabel, actionX + actionW / 2, actionY + actionH / 2);
    } else if (cur) {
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
        // Raise the picked card, and the card under the pointer slightly.
        const y = cardsY + (i === G.picked ? -10 : i === overCard ? -4 : 0);
        if (i === G.picked) {
          p.stroke(255);
          p.strokeWeight(2);
        } else if (G.swaps > 0) {
          p.stroke(90, 170, 250);
          p.strokeWeight(2);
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
    if (cur && actionLabel === "") {
      p.textAlign(p.RIGHT, p.BOTTOM);
      p.fill(160);
      p.text(`Deck ${cur.drawPile.length}  Discard ${cur.discard.length}`, p.width - 10, p.height - 4);
    }

    // Draw the panel.
    p.fill(32, 40, 54);
    p.rect(0, 0, panelW, panelH);

    // Quota block: the round's target, the most important number, with a red accent as in Balatro's blind.
    p.fill(18, 24, 34);
    p.rect(bx, quotaY, bw, 70, 10);
    p.fill(222, 76, 60);
    p.rect(bx, quotaY, 6, 70, 10, 0, 0, 10);
    p.fill(170);
    p.textSize(13);
    p.textAlign(p.LEFT, p.TOP);
    p.text(`ROUND ${G.round} QUOTA`, bx + 16, quotaY + 10);
    p.fill(240, 96, 78);
    p.textSize(32);
    p.text(`${G.quota}`, bx + 16, quotaY + 28);
    p.fill(170);
    p.textSize(13);
    p.textAlign(p.RIGHT, p.BASELINE);
    p.text(`hold by end of turn ${G.turnsPerRound}`, bx + bw - 12, quotaY + 56);

    // Yield block: the yield held against the quota, with net income per turn across all settlements and a progress bar.
    const met = G.pool >= G.quota;
    p.fill(18, 24, 34);
    p.rect(bx, yieldY, bw, 84, 10);
    p.fill(170);
    p.textSize(13);
    p.textAlign(p.LEFT, p.TOP);
    p.text("YIELD HELD", bx + 16, yieldY + 10);
    p.textAlign(p.RIGHT, p.TOP);
    if (met) p.fill(110, 210, 130);
    else p.fill(240, 140, 120);
    p.text(met ? "Quota met" : `${G.quota - G.pool} short`, bx + bw - 12, yieldY + 10);
    p.fill(90, 170, 250);
    p.textSize(32);
    p.textAlign(p.LEFT, p.TOP);
    p.text(`${G.pool}`, bx + 16, yieldY + 28);
    if (totalNet >= 0) p.fill(110, 210, 130);
    else p.fill(240, 140, 120);
    p.textSize(16);
    p.textAlign(p.RIGHT, p.BASELINE);
    p.text(`${totalNet >= 0 ? "+" : ""}${totalNet} per turn`, bx + bw - 12, yieldY + 56);
    p.fill(45, 55, 72);
    p.rect(bx + 16, yieldY + 66, bw - 28, 8, 4);
    if (met) p.fill(110, 210, 130);
    else p.fill(90, 170, 250);
    p.rect(bx + 16, yieldY + 66, (bw - 28) * Math.max(0, Math.min(1, G.pool / G.quota)), 8, 4);

    // Stats row: turn, round, and the number of settlements.
    const cellW = (bw - 16) / 3;
    const cells = [
      ["TURN", `${G.turn}/${G.turnsPerRound}`],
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

    // End turn button: a large touch target that previews its effect and darkens while pressed.
    const enabled = G.phase === "play";
    if (!enabled) p.fill(60, 66, 78);
    else if (overButton && p.mouseIsPressed) p.fill(36, 92, 170);
    else p.fill(52, 120, 210);
    p.rect(bx, buttonY, bw, buttonH, 10);
    p.fill(enabled ? 255 : 150);
    p.textSize(20);
    p.textAlign(p.CENTER, p.CENTER);
    let label = `End turn  ${totalNet >= 0 ? "+" : ""}${totalNet}`;
    if (G.phase === "found") label = "Choose a corner first";
    else if (G.swaps > 0) label = "Keep the rest";
    p.text(label, bx + bw / 2, buttonY + buttonH / 2);

    // Round result: dim the screen and state the outcome in words as well as colour.
    if (G.phase === "met" || G.phase === "missed") {
      const w = Math.min(320, p.width - 40);
      const h = 166;
      const x = (p.width - w) / 2;
      const y = p.height / 2 - h / 2;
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
      p.fill(150);
      p.textSize(13);
      p.text(G.phase === "met" ? "Tap to continue" : "Tap to restart", x + w / 2, y + 136);
    }
  };
});
