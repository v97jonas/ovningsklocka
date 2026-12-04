(() => {
  const fileInput = document.querySelector("#csv-file");
  const fileStatus = document.querySelector("#file-status");
  const setup = document.querySelector("#setup");
  const session = document.querySelector("#session");
  const totalTime = document.querySelector("#total-time");
  const sessionFileName = document.querySelector("#session-file-name");
  const photoInput = document.querySelector("#photo-file");
  const photoStatus = document.querySelector("#photo-status");
  const review = document.querySelector("#review");
  const reviewRows = document.querySelector("#review-rows");
  const reviewStatus = document.querySelector("#review-status");
  const outputFilename = document.querySelector("#output-filename");
  const saveCsvButton = document.querySelector("#save-csv");
  const useOcrButton = document.querySelector("#use-ocr");
  const cancelReviewButton = document.querySelector("#cancel-review");
  const exerciseTitle = document.querySelector("#exercise-title");
  const exerciseTime = document.querySelector("#exercise-time");
  const nextExerciseMessage = document.querySelector("#next-exercise");
  const nextExercise = document.querySelector("#next-exercise span");
  const exerciseCard = document.querySelector("#exercise-card");
  const progressLabel = document.querySelector("#progress-label");
  const progressFill = document.querySelector("#progress-fill");
  const toggleButton = document.querySelector("#toggle");
  const toggleLabel = document.querySelector("#toggle-label");
  const toggleIcon = document.querySelector("#toggle-icon");
  const skipButton = document.querySelector("#skip");
  const restartButton = document.querySelector("#restart");
  const changeFileButton = document.querySelector("#change-file");
  const sessionStatus = document.querySelector("#session-status");
  const swedishColors = new Map([
    ["vit", "white"],
    ["svart", "black"],
    ["röd", "red"],
    ["grön", "green"],
    ["blå", "blue"],
    ["gul", "yellow"],
    ["orange", "orange"],
    ["lila", "purple"],
    ["rosa", "pink"],
    ["brun", "brown"],
    ["grå", "gray"],
    ["turkos", "turquoise"],
    ["ljusblå", "lightblue"],
    ["mörkblå", "darkblue"],
    ["ljusgrön", "lightgreen"],
    ["mörkgrön", "darkgreen"],
    ["rod", "red"],
    ["gron", "green"],
    ["bla", "blue"],
    ["gra", "gray"],
    ["ljusbla", "lightblue"],
    ["morkbla", "darkblue"],
    ["ljusgron", "lightgreen"],
    ["morkgron", "darkgreen"]
  ]);

  let exercises = [];
  let index = 0;
  let remaining = 0;
  let running = false;
  let finished = false;
  let lastTick = 0;
  let timerId = null;
  let tesseractPromise = null;

  function parseCsv(source) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;

    for (let i = 0; i < source.length; i += 1) {
      const character = source[i];
      if (quoted) {
        if (character === '"' && source[i + 1] === '"') {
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
        if (character === "\r" && source[i + 1] === "\n") i += 1;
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

  function parseExercises(source) {
    const rows = parseCsv(source.replace(/^\uFEFF/, ""));
    if (!rows.length) throw new Error("CSV-filen är tom.");

    const normalized = rows[0].map((cell) => cell.toLocaleLowerCase("sv-SE").trim());
    const textColumn = normalized.indexOf("text");
    const timeColumn = normalized.indexOf("tid");
    const colorColumn = normalized.indexOf("färg") !== -1
      ? normalized.indexOf("färg")
      : normalized.indexOf("farg");
    if (textColumn < 0 || timeColumn < 0 || colorColumn < 0) {
      throw new Error("Första raden måste innehålla rubrikerna text, tid och färg.");
    }

    const result = rows.slice(1).map((cells, rowIndex) => {
      const text = cells[textColumn] || "";
      const duration = Number((cells[timeColumn] || "").replace(",", "."));
      const color = cells[colorColumn] || "";
      const cssColor = swedishColors.get(color.toLocaleLowerCase("sv-SE")) || color;
      const line = rowIndex + 2;
      if (!text) throw new Error(`Rad ${line}: text saknas.`);
      if (!Number.isSafeInteger(duration) || duration < 1) {
        throw new Error(`Rad ${line}: tid ska vara ett helt antal sekunder större än noll.`);
      }
      if (!CSS.supports("color", cssColor)) {
        throw new Error(`Rad ${line}: "${color}" är inte en giltig färg. Använd ett färgnamn eller en färgkod som #FF0000, rgb(255, 0, 0) eller hsl(0, 100%, 50%).`);
      }
      return { text, duration, color: cssColor };
    });

    if (!result.length) throw new Error("CSV-filen innehåller inga övningar.");
    return result;
  }

  function getBaseName(fileName) {
    return fileName.replace(/\.[^.]+$/, "");
  }

  function normalizeFileName(value) {
    return value.trim().replace(/\.csv$/i, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-");
  }

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractPromise) return tesseractPromise;
    tesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      script.async = true;
      script.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error("OCR-biblioteket kunde inte starta."));
      };
      script.onerror = () => {
        tesseractPromise = null;
        reject(new Error("OCR-biblioteket kunde inte hämtas. Kontrollera internetanslutningen och försök igen."));
      };
      document.head.append(script);
    });
    return tesseractPromise;
  }

  function normalizeHeader(value) {
    return value.toLocaleLowerCase("sv-SE").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z]/g, "");
  }

  function extractExercisesFromOcr(data) {
    const lines = data.lines || [];
    const headerCandidates = lines.map((line) => {
      const words = (line.words || []).map((word) => ({
        key: normalizeHeader(word.text),
        center: (word.bbox.x0 + word.bbox.x1) / 2
      }));
      const columns = {};
      words.forEach((word) => {
        if (["text", "tid", "farg"].includes(word.key)) columns[word.key] = word.center;
      });
      return { line, columns };
    });
    const header = headerCandidates.find(({ columns }) =>
      Number.isFinite(columns.text) && Number.isFinite(columns.tid) && Number.isFinite(columns.farg)
    );
    if (!header) {
      throw new Error("Hittade inte rubrikerna text, tid och färg i bilden. Ta en tydligare bild där rubrikraden syns.");
    }

    const orderedColumns = Object.entries(header.columns).sort((a, b) => a[1] - b[1]);
    const boundaries = orderedColumns.slice(0, -1).map((column, i) =>
      (column[1] + orderedColumns[i + 1][1]) / 2
    );
    const headerBottom = header.line.bbox.y1;
    const rows = [];
    lines.filter((line) => line.bbox.y0 >= headerBottom && line !== header.line).forEach((line) => {
      const cells = { text: [], tid: [], farg: [] };
      (line.words || []).forEach((word) => {
        const x = (word.bbox.x0 + word.bbox.x1) / 2;
        const columnIndex = boundaries.findIndex((boundary) => x < boundary);
        const column = orderedColumns[columnIndex < 0 ? orderedColumns.length - 1 : columnIndex][0];
        cells[column].push({ x, text: word.text });
      });
      const row = {};
      Object.entries(cells).forEach(([key, words]) => {
        row[key] = words.sort((a, b) => a.x - b.x).map((word) => word.text).join(" ").trim();
      });
      if (row.text || row.tid || row.farg) {
        rows.push({ text: row.text, duration: row.tid, color: row.farg });
      }
    });
    if (!rows.length) throw new Error("Hittade inga övningar under rubrikraden.");
    return rows;
  }

  function renderReviewRows(rows) {
    reviewRows.replaceChildren();
    rows.forEach((exercise, index) => {
      const row = document.createElement("tr");
      [
        ["text", exercise.text, "Övningens text"],
        ["duration", exercise.duration, "Tid i sekunder"],
        ["color", exercise.color, "Färg"]
      ].forEach(([key, value, label]) => {
        const cell = document.createElement("td");
        const input = document.createElement("input");
        input.type = "text";
        input.value = value;
        input.setAttribute("aria-label", `${label}, rad ${index + 1}`);
        input.dataset.column = key;
        if (key === "duration") input.inputMode = "numeric";
        cell.append(input);
        row.append(cell);
      });
      reviewRows.append(row);
    });
  }

  function collectReviewExercises() {
    return Array.from(reviewRows.querySelectorAll("tr")).map((row) => ({
      text: row.querySelector('[data-column="text"]').value.trim(),
      duration: row.querySelector('[data-column="duration"]').value.trim(),
      color: row.querySelector('[data-column="color"]').value.trim()
    }));
  }

  function buildCsv(rows) {
    const escapeCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
    return [
      ["text", "tid", "färg"],
      ...rows.map((row) => [row.text, row.duration, row.color])
    ].map((row) => row.map(escapeCell).join(",")).join("\r\n");
  }

  function validateReview() {
    const baseName = normalizeFileName(outputFilename.value);
    if (!baseName) throw new Error("Skriv ett filnamn först.");
    const rows = collectReviewExercises();
    if (!rows.length) throw new Error("Det finns inga övningar att spara.");
    const parsed = parseExercises(buildCsv(rows));
    return { baseName, rows, parsed };
  }

  function downloadCsv(baseName, rows) {
    const blob = new Blob(["\uFEFF", buildCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${baseName}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function formatTime(seconds) {
    const safeSeconds = Math.max(0, Math.ceil(seconds));
    const hours = Math.floor(safeSeconds / 3600);
    const minutes = Math.floor((safeSeconds % 3600) / 60);
    const remainder = safeSeconds % 60;
    const clock = [minutes, remainder].map((value) => String(value).padStart(2, "0")).join(":");
    return hours ? `${String(hours).padStart(2, "0")}:${clock}` : clock;
  }

  function getTotalRemaining() {
    return remaining + exercises.slice(index + 1).reduce((sum, exercise) => sum + exercise.duration, 0);
  }

  function setExerciseContrast(color) {
    exerciseCard.style.backgroundColor = color;
    const colorChannels = getComputedStyle(exerciseCard)
      .backgroundColor.match(/[\d.]+/g)
      ?.slice(0, 3)
      .map(Number);
    if (!colorChannels || colorChannels.length !== 3) {
      throw new Error(`Kunde inte avgöra kontrast för färgen "${color}".`);
    }

    const [red, green, blue] = colorChannels.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const useLightText = luminance < 0.179;

    exerciseCard.style.setProperty("--exercise-text-color", useLightText ? "#ffffff" : "#172b4d");
    exerciseCard.style.setProperty(
      "--exercise-secondary-color",
      useLightText ? "rgba(255, 255, 255, .78)" : "rgba(23, 43, 77, .68)"
    );
  }

  function render() {
    const current = exercises[index];
    if (!current) return;
    exerciseTitle.textContent = current.text;
    exerciseTime.textContent = formatTime(remaining);
    totalTime.textContent = formatTime(getTotalRemaining());
    setExerciseContrast(current.color);
    progressLabel.textContent = `ÖVNING ${index + 1} AV ${exercises.length}`;
    progressFill.style.width = `${(index / exercises.length) * 100}%`;
    const upcomingExercise = exercises[index + 1];
    nextExerciseMessage.hidden = !upcomingExercise;
    if (upcomingExercise) nextExercise.textContent = upcomingExercise.text;
    skipButton.disabled = finished;
  }

  function setRunning(nextRunning) {
    running = nextRunning;
    lastTick = performance.now();
    toggleLabel.textContent = running ? "Pausa" : "Fortsätt";
    toggleIcon.textContent = running ? "Ⅱ" : "▶";
    toggleButton.setAttribute("aria-label", running ? "Pausa nedräkningen" : "Fortsätt nedräkningen");
    if (timerId !== null) window.clearInterval(timerId);
    timerId = running ? window.setInterval(tick, 100) : null;
    if (!finished) sessionStatus.textContent = running ? "" : "Pausad";
  }

  function finish() {
    running = false;
    finished = true;
    if (timerId !== null) window.clearInterval(timerId);
    timerId = null;
    remaining = 0;
    progressFill.style.width = "100%";
    exerciseTime.textContent = "00:00";
    totalTime.textContent = "00:00";
    toggleLabel.textContent = "Klar!";
    toggleIcon.textContent = "✓";
    toggleButton.disabled = true;
    skipButton.disabled = true;
    sessionStatus.textContent = "Alla övningar är klara. Bra jobbat!";
  }

  function advance() {
    if (index + 1 >= exercises.length) {
      finish();
      return;
    }
    index += 1;
    remaining = exercises[index].duration;
    render();
  }

  function tick() {
    if (!running || finished) return;
    const now = performance.now();
    remaining -= (now - lastTick) / 1000;
    lastTick = now;
    while (remaining <= 0 && index < exercises.length - 1) {
      const overflow = remaining;
      advance();
      remaining += overflow;
    }
    if (remaining <= 0) {
      finish();
    } else {
      render();
    }
  }

  function startSession(loadedExercises, fileName) {
    if (timerId !== null) window.clearInterval(timerId);
    exercises = loadedExercises;
    index = 0;
    remaining = exercises[0].duration;
    running = false;
    finished = false;
    toggleButton.disabled = false;
    setup.hidden = true;
    review.hidden = true;
    session.hidden = false;
    sessionFileName.textContent = fileName;
    sessionFileName.title = fileName;
    sessionFileName.hidden = false;
    sessionStatus.textContent = "";
    render();
    setRunning(true);
  }

  fileInput.addEventListener("change", async () => {
    const [file] = fileInput.files || [];
    if (!file) return;
    fileStatus.hidden = true;
    try {
      const loadedExercises = parseExercises(await file.text());
      startSession(loadedExercises, getBaseName(file.name));
    } catch (error) {
      fileStatus.textContent = error.message;
      fileStatus.hidden = false;
      fileInput.value = "";
    }
  });

  photoInput.addEventListener("change", async () => {
    const [image] = photoInput.files || [];
    if (!image) return;
    photoStatus.textContent = "Läser bilden lokalt. Det kan ta en liten stund första gången.";
    photoStatus.hidden = false;
    let worker;
    try {
      const tesseract = await loadTesseract();
      worker = await tesseract.createWorker("swe+eng", 1, {
        logger: (message) => {
          if (message.status === "recognizing text" && message.progress) {
            photoStatus.textContent = `Läser text i bilden: ${Math.round(message.progress * 100)} %`;
          } else if (message.status) {
            photoStatus.textContent = `Förbereder lokal textigenkänning: ${message.status}`;
          }
        }
      });
      const result = await worker.recognize(image);
      renderReviewRows(extractExercisesFromOcr(result.data));
      outputFilename.value = getBaseName(image.name) || "ovningar";
      photoStatus.hidden = true;
      reviewStatus.hidden = true;
      setup.hidden = true;
      review.hidden = false;
    } catch (error) {
      photoStatus.textContent = error.message || "Kunde inte läsa bilden. Prova igen med en tydligare bild.";
    } finally {
      if (worker) await worker.terminate();
      photoInput.value = "";
    }
  });

  saveCsvButton.addEventListener("click", () => {
    reviewStatus.hidden = true;
    try {
      const { baseName, rows } = validateReview();
      downloadCsv(baseName, rows);
      reviewStatus.textContent = `CSV-filen ${baseName}.csv har sparats.`;
      reviewStatus.hidden = false;
    } catch (error) {
      reviewStatus.textContent = error.message;
      reviewStatus.hidden = false;
    }
  });

  useOcrButton.addEventListener("click", () => {
    reviewStatus.hidden = true;
    try {
      const { baseName, parsed } = validateReview();
      startSession(parsed, baseName);
    } catch (error) {
      reviewStatus.textContent = error.message;
      reviewStatus.hidden = false;
    }
  });

  cancelReviewButton.addEventListener("click", () => {
    review.hidden = true;
    setup.hidden = false;
    photoStatus.hidden = true;
  });

  toggleButton.addEventListener("click", () => {
    if (!finished) setRunning(!running);
  });
  skipButton.addEventListener("click", () => {
    if (!finished) {
      advance();
      lastTick = performance.now();
    }
  });
  restartButton.addEventListener("click", () => startSession(exercises, sessionFileName.textContent));
  changeFileButton.addEventListener("click", () => {
    if (timerId !== null) window.clearInterval(timerId);
    timerId = null;
    running = false;
    session.hidden = true;
    sessionFileName.hidden = true;
    setup.hidden = false;
    fileInput.value = "";
  });

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.error("Kunde inte aktivera offline-stöd:", error);
      });
    });
  }
})();
