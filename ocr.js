(() => {
  const knownColors = new Set([
    "vit", "svart", "röd", "grön", "blå", "gul", "orange", "lila", "rosa",
    "brun", "grå", "turkos", "ljusblå", "mörkblå", "ljusgrön", "mörkgrön",
    "red", "green", "blue", "yellow", "black", "white", "purple", "pink", "brown",
    "gray", "grey", "turquoise", "lightblue", "darkblue", "lightgreen", "darkgreen"
  ]);

  function parseCsv(source) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const text = source.replace(/^\uFEFF/, "");
    const firstLine = text.split(/\r\n?|\n/, 1)[0] || "";
    const delimiterCounts = [
      ["\t", (firstLine.match(/\t/g) || []).length],
      [";", (firstLine.match(/;/g) || []).length],
      [",", (firstLine.match(/,/g) || []).length]
    ];
    const delimiter = delimiterCounts.reduce((best, candidate) =>
      candidate[1] > best[1] ? candidate : best
    )[0];

    for (let i = 0; i < text.length; i += 1) {
      const character = text[i];
      if (quoted) {
        if (character === '"' && text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else if (character === '"') {
          quoted = false;
        } else {
          field += character;
        }
      } else if (character === '"') {
        quoted = true;
      } else if (character === delimiter && delimiterCounts.some(([, count]) => count > 0)) {
        row.push(field.trim());
        field = "";
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[i + 1] === "\n") i += 1;
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += character;
      }
    }

    if (quoted) throw new Error("CSV-filen innehåller ett citattecken som inte stängts.");
    row.push(field.trim());
    if (row.some((cell) => cell !== "")) rows.push(row);
    return rows;
  }

  function normalizeHeader(value) {
    return value.toLocaleLowerCase("sv-SE").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z]/g, "");
  }

  function isColor(value) {
    const color = value.trim().toLocaleLowerCase("sv-SE");
    return knownColors.has(color) || (typeof CSS !== "undefined" && CSS.supports("color", value));
  }

  function isPositiveInteger(value) {
    return /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
  }

  function splitLeadingColor(value) {
    const text = value.trim();
    const token = text.match(/^(#[\da-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|[^\s,;]+)/i)?.[0];
    if (!token || !isColor(token)) return null;
    return { color: token, remainder: text.slice(token.length).trim() };
  }

  function parseFlatTableRow(cells) {
    const normalized = cells.map(normalizeHeader);
    const textIndex = normalized.indexOf("text");
    const timeIndex = normalized.indexOf("tid");
    const colorIndex = normalized.findIndex((value, index) =>
      index >= 2 && value.startsWith("farg")
    );
    if (textIndex !== 0 || timeIndex !== 1 || colorIndex !== 2) return null;

    let text = cells[colorIndex].replace(/^\s*färg\b/i, "").trim();
    let index = colorIndex + 1;
    const exercises = [];
    while (index < cells.length) {
      if (!text) {
        const nextText = cells[index]?.trim() || "";
        if (!nextText || /^\d+$/.test(nextText)) break;
        text = nextText;
        index += 1;
      }

      const duration = cells[index]?.trim() || "";
      const splitColor = splitLeadingColor(cells[index + 1] || "");
      if (!splitColor) {
        exercises.push({
          text,
          duration: /^\d+$/.test(duration) ? duration : "",
          color: "",
          uncertain: true
        });
        break;
      }

      exercises.push({
        text,
        duration,
        color: splitColor.color,
        uncertain: !text || !isPositiveInteger(duration) || !isColor(splitColor.color)
      });
      text = splitColor.remainder;
      index += 2;
    }

    return exercises.length ? exercises : null;
  }

  function parsePastedExercises(source) {
    const rows = parseCsv(source);
    if (!rows.length) throw new Error("Klistra in den skannade texten först.");

    if (rows.length === 1) {
      const flatRows = parseFlatTableRow(rows[0]);
      if (flatRows) return flatRows;
    }

    const normalizedRows = rows.map((row) => row.map(normalizeHeader));
    const headerIndex = normalizedRows.findIndex((row) =>
      row.includes("text") && row.includes("tid") && row.includes("farg")
    );
    if (headerIndex >= 0) {
      const header = normalizedRows[headerIndex];
      const textIndex = header.indexOf("text");
      const timeIndex = header.indexOf("tid");
      const colorIndex = header.indexOf("farg");
      const exercises = rows.slice(headerIndex + 1)
        .filter((row) => row.some((cell) => cell.trim()))
        .map((row) => {
          const text = row[textIndex] || "";
          const duration = row[timeIndex] || "";
          const color = row[colorIndex] || "";
          return {
            text,
            duration,
            color,
            uncertain: !text || !isPositiveInteger(duration) || !isColor(color)
          };
        });
      if (!exercises.length) throw new Error("Hittade inga övningar efter rubrikraden.");
      return exercises;
    }

    if (rows.some((row) => row.length > 1)) {
      throw new Error("Tabellen behöver rubrikerna Text, Tid och Färg på samma rad.");
    }

    const lines = source.split(/\r\n?|\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const exercises = [];
    let textParts = [];
    let pending = null;
    const tokenPattern = /#[\da-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|[^\s,;]+/gi;

    lines.forEach((line) => {
      const headerWords = line.split(/\s+/).map(normalizeHeader);
      if (headerWords.includes("text") && headerWords.includes("tid")
        && headerWords.includes("farg")) return;

      const tokens = line.match(tokenPattern) || [];
      const durationIndex = tokens.findIndex((token) => /^\d+$/.test(token));
      const colorIndex = tokens.findIndex((token, index) => index !== durationIndex && isColor(token));
      if (durationIndex >= 0 && colorIndex >= 0) {
        const text = [
          ...textParts,
          ...tokens.filter((_, index) => index !== durationIndex && index !== colorIndex)
        ].join(" ").trim();
        const duration = tokens[durationIndex];
        const color = tokens[colorIndex];
        exercises.push({
          text,
          duration,
          color,
          uncertain: !text || !isPositiveInteger(duration) || !isColor(color)
        });
        textParts = [];
        pending = null;
      } else if (durationIndex >= 0) {
        const text = [...textParts, ...tokens.filter((_, index) => index !== durationIndex)].join(" ").trim();
        if (pending) exercises.push({ ...pending, uncertain: true });
        pending = { text, duration: tokens[durationIndex], color: "", uncertain: true };
        textParts = [];
      } else if (colorIndex >= 0) {
        const text = [
          ...textParts,
          ...tokens.filter((_, index) => index !== colorIndex)
        ].join(" ").trim();
        const exercise = {
          text: [pending?.text, text].filter(Boolean).join(" ").trim(),
          duration: pending?.duration || "",
          color: tokens[colorIndex],
          uncertain: !pending || !isPositiveInteger(pending.duration) || !text && !pending.text
        };
        exercises.push(exercise);
        pending = null;
        textParts = [];
      } else {
        textParts.push(line);
      }
    });

    if (pending) exercises.push(pending);
    if (textParts.length) {
      exercises.push({
        text: textParts.join(" ").trim(),
        duration: "",
        color: "",
        uncertain: true
      });
    }
    if (!exercises.length) {
      throw new Error("Kunde inte hitta några övningar. Klistra in en tabell med rubrikerna Text, Tid och Färg, eller en rad per övning.");
    }
    return exercises;
  }

  function validWord(word) {
    return word && word.bbox
      && [word.bbox.x0, word.bbox.x1, word.bbox.y0, word.bbox.y1].every(Number.isFinite)
      && word.bbox.x1 > word.bbox.x0 && word.bbox.y1 > word.bbox.y0;
  }

  function headerMatch(value) {
    const key = normalizeHeader(value);
    if (["text", "tid", "farg"].includes(key)) return key;
    if (key.length < 3 || key.length > 5) return "";
    const candidates = ["text", "tid", "farg"];
    for (const candidate of candidates) {
      if (key.length === candidate.length && [...key].filter((letter, index) => letter !== candidate[index]).length === 1) {
        return candidate;
      }
    }
    return "";
  }

  function median(values) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function joinColumnWords(words) {
    const lines = [];
    [...words].sort((a, b) => a.y - b.y).forEach((item) => {
      const line = lines.find((candidate) =>
        Math.abs(candidate.centerY - item.y) <= Math.max(3, Math.min(candidate.height, item.height) * 0.65)
      );
      if (line) {
        line.items.push(item);
        line.centerY = line.items.reduce((sum, entry) => sum + entry.y, 0) / line.items.length;
        line.height = line.items.reduce((sum, entry) => sum + entry.height, 0) / line.items.length;
      } else {
        lines.push({ items: [item], centerY: item.y, height: item.height });
      }
    });
    return lines
      .sort((a, b) => a.centerY - b.centerY)
      .flatMap((line) => line.items.sort((a, b) => a.x - b.x))
      .map(({ word }) => word.text)
      .join(" ")
      .trim();
  }

  function extractExercisesFromOcr(data) {
    const lines = data.lines || [];
    const candidates = lines.map((line) => {
      const words = (line.words || []).filter(validWord);
      const matches = {};
      words.forEach((word) => {
        const key = headerMatch(word.text);
        if (key && (!matches[key] || (word.confidence || 0) > (matches[key].confidence || 0))) {
          matches[key] = word;
        }
      });
      return { line, words, matches };
    }).filter(({ matches }) => matches.text && matches.tid && matches.farg);

    if (!candidates.length) {
      throw new Error("Hittade inte rubrikerna text, tid och färg i bilden. Ta en tydligare bild där rubrikraden syns.");
    }

    const header = candidates[0];
    const headerWords = Object.entries(header.matches)
      .map(([key, word]) => ({ key, word, centerX: (word.bbox.x0 + word.bbox.x1) / 2 }))
      .sort((a, b) => a.centerX - b.centerX);
    if (headerWords[0].key !== "text" || headerWords[1].key !== "tid" || headerWords[2].key !== "farg") {
      throw new Error("Rubrikerna måste stå i ordningen text, tid, färg.");
    }

    const originX = median(headerWords.map(({ centerX }) => centerX));
    const headerCenters = headerWords.map(({ centerX, word }) => ({
      x: centerX,
      y: (word.bbox.y0 + word.bbox.y1) / 2
    }));
    const originY = median(headerCenters.map(({ y }) => y));
    const denominator = headerCenters.reduce((sum, point) => sum + (point.x - originX) ** 2, 0);
    const slope = denominator
      ? headerCenters.reduce((sum, point) => sum + (point.x - originX) * (point.y - originY), 0) / denominator
      : 0;
    const adjustY = (x, y) => y - slope * (x - originX);
    const adjustX = (x, y) => x - slope * (y - originY);
    const headerCenterY = median(headerWords.map(({ word }) => adjustY(
      (word.bbox.x0 + word.bbox.x1) / 2,
      (word.bbox.y0 + word.bbox.y1) / 2
    )));
    const headerHeight = median(headerWords.map(({ word }) => word.bbox.y1 - word.bbox.y0));

    const boundaries = [0, 1].map((index) => {
      const left = headerWords[index].word.bbox;
      const right = headerWords[index + 1].word.bbox;
      const gapMidpoint = (left.x1 + right.x0) / 2;
      const centerMidpoint = (
        (left.x0 + left.x1) / 2 + (right.x0 + right.x1) / 2
      ) / 2;
      return left.x1 <= right.x0 ? (gapMidpoint + centerMidpoint) / 2 : centerMidpoint;
    });
    const tableLeft = headerWords[0].word.bbox.x0 - headerHeight * 4;
    const tableRight = headerWords[2].word.bbox.x1 + headerHeight * 4;

    const headerWordSet = new Set(Object.values(header.matches));
    const words = lines.flatMap((line) => line.words || [])
      .filter(validWord)
      .filter((word) => !headerWordSet.has(word))
      .map((word) => {
        const centerX = (word.bbox.x0 + word.bbox.x1) / 2;
        const centerY = (word.bbox.y0 + word.bbox.y1) / 2;
        return {
          word,
          x: adjustX(centerX, centerY),
          y: adjustY(centerX, centerY),
          height: word.bbox.y1 - word.bbox.y0
        };
      })
      .filter(({ x, y }) => x >= tableLeft && x <= tableRight
        && y > headerCenterY + Math.max(2, headerHeight * 0.65))
      .map((item) => {
        const column = boundaries.findIndex((boundary) => item.x < boundary);
        const detectedColumn = column < 0 ? 2 : column;
        const isTimeValue = /^\d+$/.test(item.word.text.trim());
        return {
          ...item,
          column: detectedColumn === 1 && !isTimeValue ? 0 : detectedColumn
        };
      });

    const markers = words.filter(({ column, word }) =>
      (column === 1 && /^\d+$/.test(word.text.trim()))
      || (column === 2 && isColor(word.text))
    ).sort((a, b) => a.y - b.y);
    const anchors = [];
    markers.forEach((marker) => {
      const anchor = anchors.find((candidate) =>
        Math.abs(candidate.centerY - marker.y) <= Math.max(5, Math.min(candidate.height, marker.height) * 0.8)
      );
      if (anchor) {
        anchor.markers.push(marker);
        anchor.centerY = anchor.markers.reduce((sum, item) => sum + item.y, 0) / anchor.markers.length;
        anchor.height = anchor.markers.reduce((sum, item) => sum + item.height, 0) / anchor.markers.length;
      } else {
        anchors.push({ markers: [marker], centerY: marker.y, height: marker.height });
      }
    });
    anchors.sort((a, b) => a.centerY - b.centerY);

    if (anchors.length) {
      const textLines = [];
      words.filter(({ column }) => column === 0).sort((a, b) => a.y - b.y).forEach((item) => {
        const textLine = textLines.find((candidate) =>
          Math.abs(candidate.centerY - item.y) <= Math.max(4, Math.min(candidate.height, item.height) * 0.8)
        );
        if (textLine) {
          textLine.items.push(item);
          textLine.centerY = textLine.items.reduce((sum, entry) => sum + entry.y, 0) / textLine.items.length;
          textLine.height = textLine.items.reduce((sum, entry) => sum + entry.height, 0) / textLine.items.length;
        } else {
          textLines.push({ items: [item], centerY: item.y, height: item.height });
        }
      });
      textLines.forEach((textLine) => {
        const nearest = anchors.reduce((best, anchor) =>
          Math.abs(anchor.centerY - textLine.centerY) < Math.abs(best.centerY - textLine.centerY) ? anchor : best
        );
        if (Math.abs(nearest.centerY - textLine.centerY) > Math.max(headerHeight * 1.5, textLine.height * 2.5)) {
          anchors.push({ centerY: textLine.centerY, height: textLine.height, textOnly: true });
        }
      });
      anchors.sort((a, b) => a.centerY - b.centerY);
    }

    if (!anchors.length) {
      const fallbackGroups = [];
      words.sort((a, b) => a.y - b.y).forEach((item) => {
        const group = fallbackGroups.find((candidate) =>
          Math.abs(candidate.centerY - item.y) <= Math.max(5, Math.min(candidate.height, item.height) * 0.8)
        );
        if (group) {
          group.items.push(item);
          group.centerY = group.items.reduce((sum, entry) => sum + entry.y, 0) / group.items.length;
          group.height = group.items.reduce((sum, entry) => sum + entry.height, 0) / group.items.length;
        } else {
          fallbackGroups.push({ items: [item], centerY: item.y, height: item.height });
        }
      });
      anchors.push(...fallbackGroups.map((group) => ({ centerY: group.centerY, height: group.height })));
    }

    const rows = anchors.map((anchor, index) => {
      const previous = anchors[index - 1];
      const next = anchors[index + 1];
      const top = previous ? (previous.centerY + anchor.centerY) / 2 : -Infinity;
      const bottom = next ? (anchor.centerY + next.centerY) / 2 : Infinity;
      const items = words.filter(({ y }) => y >= top && y < bottom);
      const cells = [[], [], []];
      items.forEach((item) => cells[item.column].push(item));
      const values = cells.map(joinColumnWords);
      const [text, duration, color] = values;
      const confidence = items.some(({ word }) => Number.isFinite(word.confidence) && word.confidence < 65);
      return {
        text,
        duration,
        color,
        uncertain: confidence || !text || !isPositiveInteger(duration) || !isColor(color)
      };
    }).filter(({ text, duration, color }) => text || duration || color);

    if (!rows.length) throw new Error("Hittade inga övningar under rubrikraden.");
    return rows;
  }

  function grayscalePixels(imageData) {
    const gray = new Uint8ClampedArray(imageData.width * imageData.height);
    for (let pixel = 0, index = 0; index < imageData.data.length; index += 4, pixel += 1) {
      gray[pixel] = imageData.data[index] * 0.299
        + imageData.data[index + 1] * 0.587
        + imageData.data[index + 2] * 0.114;
    }
    return gray;
  }

  function isolatedNoiseRatio(gray, width, height) {
    let isolated = 0;
    let samples = 0;
    for (let y = 1; y < height - 1; y += 2) {
      for (let x = 1; x < width - 1; x += 2) {
        const index = y * width + x;
        const center = gray[index];
        const neighbors = [gray[index - width], gray[index + width], gray[index - 1], gray[index + 1]];
        const neighborMean = neighbors.reduce((sum, value) => sum + value, 0) / neighbors.length;
        if (Math.abs(center - neighborMean) > 75) isolated += 1;
        samples += 1;
      }
    }
    return samples ? isolated / samples : 0;
  }

  function medianDenoise(gray, width, height) {
    const output = gray.slice();
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const index = y * width + x;
        const top = gray[index - width];
        const bottom = gray[index + width];
        const left = gray[index - 1];
        const right = gray[index + 1];
        const middleLow = Math.max(Math.min(top, bottom), Math.min(left, right));
        const middleHigh = Math.min(Math.max(top, bottom), Math.max(left, right));
        const neighborhoodMedian = (middleLow + middleHigh) / 2;
        if (Math.abs(gray[index] - neighborhoodMedian) > 75) output[index] = neighborhoodMedian;
      }
    }
    return output;
  }

  function contrastRange(gray) {
    const histogram = new Uint32Array(256);
    gray.forEach((value) => { histogram[value] += 1; });
    const percentile = (fraction) => {
      const target = gray.length * fraction;
      let total = 0;
      for (let value = 0; value < histogram.length; value += 1) {
        total += histogram[value];
        if (total >= target) return value;
      }
      return 255;
    };
    let low = percentile(0.005);
    let high = percentile(0.995);
    if (high - low < 32) {
      low = percentile(0.00001);
      high = percentile(0.99999);
    }
    if (high - low < 32) {
      low = histogram.findIndex((count) => count > 0);
      high = 255 - histogram.slice().reverse().findIndex((count) => count > 0);
    }
    return { low, high };
  }

  function enhanceContrast(gray, low, high) {
    if (high - low < 32 || high - low >= 210) return gray;
    const range = high - low;
    return gray.map((value) => Math.max(0, Math.min(255, ((value - low) / range) * 255)));
  }

  function estimateSkew(gray, width, height) {
    const scale = Math.min(1, 700 / width, 700 / height);
    const sampleWidth = Math.max(1, Math.floor(width * scale));
    const sampleHeight = Math.max(1, Math.floor(height * scale));
    const average = gray.reduce((sum, value) => sum + value, 0) / gray.length;
    const threshold = Math.min(190, Math.max(100, average - 35));
    const points = new Int16Array(sampleWidth * sampleHeight * 2);
    let pointCount = 0;
    for (let y = 0; y < sampleHeight; y += 1) {
      for (let x = 0; x < sampleWidth; x += 1) {
        const sourceX = Math.min(width - 1, Math.floor(x / scale));
        const sourceY = Math.min(height - 1, Math.floor(y / scale));
        if (gray[sourceY * width + sourceX] < threshold) {
          points[pointCount * 2] = x;
          points[pointCount * 2 + 1] = y;
          pointCount += 1;
        }
      }
    }
    if (pointCount < 30) return 0;

    const scoreAngle = (angle) => {
      const projection = new Uint32Array(sampleHeight + Math.ceil(sampleWidth * 0.06) + 2);
      const tangent = Math.tan(angle * Math.PI / 180);
      const centerX = sampleWidth / 2;
      let total = 0;
      for (let point = 0; point < pointCount; point += 1) {
        const x = points[point * 2];
        const y = points[point * 2 + 1];
        const row = Math.max(0, Math.min(projection.length - 1, Math.round(y + (x - centerX) * tangent)));
        projection[row] += 1;
      }
      projection.forEach((count) => { total += count * count; });
      return total;
    };
    const baseline = scoreAngle(0);
    let bestAngle = 0;
    let bestScore = baseline;
    for (let angle = -3; angle <= 3.001; angle += 0.5) {
      const score = scoreAngle(angle);
      if (score > bestScore) {
        bestScore = score;
        bestAngle = angle;
      }
    }
    return Math.abs(bestAngle) >= 0.5 && bestScore > baseline * 1.04 ? bestAngle : 0;
  }

  function createOcrImage(source, selection, previewCanvas) {
    const scaleX = source.naturalWidth / previewCanvas.width;
    const scaleY = source.naturalHeight / previewCanvas.height;
    const crop = selection ? {
      x: selection.x * scaleX,
      y: selection.y * scaleY,
      width: selection.width * scaleX,
      height: selection.height * scaleY
    } : { x: 0, y: 0, width: source.naturalWidth, height: source.naturalHeight };
    const resize = Math.min(2.5, 2400 / Math.max(crop.width, crop.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(crop.width * resize));
    canvas.height = Math.max(1, Math.round(crop.height * resize));
    let context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);

    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const originalGray = grayscalePixels(imageData);
    const gray = isolatedNoiseRatio(originalGray, canvas.width, canvas.height) > 0.015
      ? medianDenoise(originalGray, canvas.width, canvas.height)
      : originalGray;
    const { low, high } = contrastRange(gray);
    const enhanced = enhanceContrast(gray, low, high);
    for (let pixel = 0, index = 0; index < imageData.data.length; index += 4, pixel += 1) {
      imageData.data[index] = enhanced[pixel];
      imageData.data[index + 1] = enhanced[pixel];
      imageData.data[index + 2] = enhanced[pixel];
    }
    context.putImageData(imageData, 0, 0);

    const angle = estimateSkew(enhanced, canvas.width, canvas.height);
    if (!angle) return canvas;
    const radians = angle * Math.PI / 180;
    const corrected = document.createElement("canvas");
    corrected.width = Math.ceil(Math.abs(canvas.width * Math.cos(radians)) + Math.abs(canvas.height * Math.sin(radians)));
    corrected.height = Math.ceil(Math.abs(canvas.height * Math.cos(radians)) + Math.abs(canvas.width * Math.sin(radians)));
    context = corrected.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, corrected.width, corrected.height);
    context.translate(corrected.width / 2, corrected.height / 2);
    context.rotate(radians);
    context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return corrected;
  }

  function buildCsv(rows) {
    const escapeCell = (value) => {
      const text = String(value);
      return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [
      ["Text", "Tid", "Färg"],
      ...rows.map((row) => [row.text, row.duration, row.color])
    ];
    return `\uFEFF${lines.map((row) => row.map(escapeCell).join(";")).join("\r\n")}`;
  }

  window.OvningsklockaOcr = Object.freeze({
    parseCsv,
    parsePastedExercises,
    extractExercisesFromOcr,
    createOcrImage,
    buildCsv
  });
})();
