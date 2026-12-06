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
      } else if (character === "," || character === ";" || character === "\t") {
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
      .sort((a, b) => a.y - b.y);

    const groups = [];
    words.forEach((item) => {
      const group = groups
        .map((candidate) => ({
          candidate,
          distance: Math.abs(candidate.centerY - item.y),
          tolerance: Math.max(4, Math.min(candidate.height, item.height) * 0.65)
        }))
        .filter(({ distance, tolerance }) => distance <= tolerance)
        .sort((a, b) => a.distance - b.distance)[0]?.candidate;
      if (group) {
        group.items.push(item);
        group.centerY = group.items.reduce((sum, entry) => sum + entry.y, 0) / group.items.length;
        group.height = group.items.reduce((sum, entry) => sum + entry.height, 0) / group.items.length;
      } else {
        groups.push({ items: [item], centerY: item.y, height: item.height });
      }
    });

    const rows = groups.map(({ items }) => {
      const cells = [[], [], []];
      items.forEach((item) => {
        const column = boundaries.findIndex((boundary) => item.x < boundary);
        cells[column < 0 ? 2 : column].push(item);
      });
      const values = cells.map((cell) => cell
        .sort((a, b) => a.x - b.x)
        .map(({ word }) => word.text)
        .join(" ")
        .trim());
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

  window.OvningsklockaOcr = Object.freeze({ parseCsv, extractExercisesFromOcr, createOcrImage, buildCsv });
})();
