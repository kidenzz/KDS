
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_KEY
);

// Dados da sessão
const participantId =
    sessionStorage.getItem('kds_participant_id') ||
    localStorage.getItem('kds_participant_id');

const connectionToken =
    sessionStorage.getItem('kds_connection_token') ||
    localStorage.getItem('kds_connection_token');

const nickname =
    sessionStorage.getItem('kds_nickname') ||
    localStorage.getItem('kds_nickname');

let session = null;
let canvasWidth = 32;
let canvasHeight = 32;

let currentTool = 'pencil';
let currentColor = '#000000';
let isDrawing = false;
let undoHistory = [];

let timerInterval = null;
let sessionCheckInterval = null;
let drawingHeartbeatInterval = null;

// Elementos HTML
const setupScreen = document.getElementById('setup-screen');
const editorScreen = document.getElementById('editor-screen');
const inactiveScreen = document.getElementById('inactive-screen');

const widthInput = document.getElementById('canvas-width');
const heightInput = document.getElementById('canvas-height');
const previewSize = document.getElementById('canvas-preview-size');

const confirmCanvasButton = document.getElementById('confirm-canvas-button');
const setupError = document.getElementById('setup-error');

const canvas = document.getElementById('drawing-canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const canvasWrapper = document.getElementById('canvas-wrapper');
const drawingInfo = document.getElementById('drawing-info');
const canvasDimensions = document.getElementById('canvas-dimensions');
const drawingTimer = document.getElementById('drawing-timer');
const editorMessage = document.getElementById('editor-message');

const undoButton = document.getElementById('undo-button');
const clearButton = document.getElementById('clear-button');
const exportButton = document.getElementById('export-button');

const finishButton = document.getElementById('finish-button');

const inactiveTitle = document.getElementById('inactive-title');
const inactiveMessage = document.getElementById('inactive-message');

const returnToLobbyButton = document.getElementById(
    'return-to-lobby-button'
);

const pixelSyncQueue = new Map();

let pixelSyncInterval = null;
let pixelSyncSending = false;


// Verifica a sessão no servidor
async function getActiveSession() {
    if (!participantId || !connectionToken) {
        return null;
    }

    const { data, error } = await supabase.rpc(
        'participant_get_active_session',
        {
            p_participant_id: participantId,
            p_connection_token: connectionToken
        }
    );

    if (error || !data || data.length === 0) {
        return null;
    }

    return data[0];
}


// Inicialização
async function initialize() {
    if (!participantId || !connectionToken) {
        showInactiveScreen();
        return;
    }

    const activeSession = await getActiveSession();

    if (!activeSession) {
        showInactiveScreen();
        return;
    }

    session = activeSession;
    startDrawingHeartbeat();

    if (session.canvas_width && session.canvas_height) {
        openEditor();
    } else {
        setupScreen.classList.remove('hidden');
    }

    startSessionMonitoring();
}


function showInactiveScreen() {
    setupScreen.classList.add('hidden');
    editorScreen.classList.add('hidden');
    inactiveScreen.classList.remove('hidden');
}


// Atualiza prévia das dimensões
function updateDimensionPreview() {
    const width = Number(widthInput.value);
    const height = Number(heightInput.value);

    previewSize.textContent =
        `${width || 0} × ${height || 0} pixels`;
}

widthInput.addEventListener('input', updateDimensionPreview);
heightInput.addEventListener('input', updateDimensionPreview);


// Configura o canvas no banco
confirmCanvasButton.addEventListener('click', async () => {
    canvasWidth = Number(widthInput.value);
    canvasHeight = Number(heightInput.value);

    if (
        !Number.isInteger(canvasWidth) ||
        !Number.isInteger(canvasHeight) ||
        canvasWidth < 8 ||
        canvasWidth > 128 ||
        canvasHeight < 8 ||
        canvasHeight > 128
    ) {
        setupError.textContent =
            'Escolha valores inteiros entre 8 e 128.';
        return;
    }

    confirmCanvasButton.disabled = true;
    confirmCanvasButton.textContent = 'CONFIGURANDO...';
    setupError.textContent = '';

    const { data, error } = await supabase.rpc(
        'configure_drawing_canvas',
        {
            p_participant_id: participantId,
            p_connection_token: connectionToken,
            p_width: canvasWidth,
            p_height: canvasHeight
        }
    );

    confirmCanvasButton.disabled = false;
    confirmCanvasButton.textContent = 'COMEÇAR A DESENHAR';

    if (error || data !== true) {
        setupError.textContent = error
            ? error.message
            : 'Não foi possível configurar o canvas.';
        return;
    }

    session = await getActiveSession();

    if (!session) {
        showInactiveScreen();
        return;
    }

    openEditor();
});


// Abre o editor
function openEditor() {
    setupScreen.classList.add('hidden');
    inactiveScreen.classList.add('hidden');
    editorScreen.classList.remove('hidden');

    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    drawingInfo.textContent =
        `Participante: ${nickname || 'Artista'}`;

    canvasDimensions.textContent =
        `${canvasWidth} × ${canvasHeight} pixels`;

    undoHistory = [];

    updateSessionTimer();
    startPixelSync();
}


// Salva estado para desfazer
function saveUndoState() {
    if (undoHistory.length >= 30) {
        undoHistory.shift();
    }

    undoHistory.push(
        ctx.getImageData(0, 0, canvasWidth, canvasHeight)
    );

    undoButton.disabled = false;
}


// Desfazer
undoButton.addEventListener('click', () => {
    if (undoHistory.length === 0) return;

    const before = ctx.getImageData(
        0, 0, canvasWidth, canvasHeight
    );

    const previousState = undoHistory.pop();

    ctx.putImageData(previousState, 0, 0);

    const after = ctx.getImageData(
        0, 0, canvasWidth, canvasHeight
    );

    queueImageDiff(before, after);

    undoButton.disabled = undoHistory.length === 0;
});

undoButton.disabled = true;

document.addEventListener('keydown', event => {
    if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'z'
    ) {
        const activeElement = document.activeElement;

        if (
            activeElement &&
            ['INPUT', 'TEXTAREA'].includes(activeElement.tagName)
        ) {
            return;
        }

        event.preventDefault();

        undoButton.click();
    }
});


// Seleção de ferramentas
document.querySelectorAll('.tool-button').forEach(button => {
    button.addEventListener('click', () => {
        currentTool = button.dataset.tool;

        document.querySelectorAll('.tool-button')
            .forEach(item => item.classList.remove('active'));

        button.classList.add('active');
    });
});


// Seleção de cores
document.querySelectorAll('.color-button').forEach(button => {
    button.addEventListener('click', () => {
        currentColor = button.dataset.color;

        document.querySelectorAll('.color-button')
            .forEach(item => item.classList.remove('selected'));

        button.classList.add('selected');
    });
});

document.getElementById('custom-color').addEventListener(
    'input',
    event => {
        currentColor = event.target.value;

        document.querySelectorAll('.color-button')
            .forEach(item => item.classList.remove('selected'));
    }
);


// Converte posição do mouse em coordenadas do pixel
function getPixelPosition(event) {
    const rect = canvas.getBoundingClientRect();

    const x = Math.floor(
        (event.clientX - rect.left) / rect.width * canvasWidth
    );

    const y = Math.floor(
        (event.clientY - rect.top) / rect.height * canvasHeight
    );

    return {
        x: Math.max(0, Math.min(canvasWidth - 1, x)),
        y: Math.max(0, Math.min(canvasHeight - 1, y))
    };
}


// Desenha um pixel
function paintPixel(x, y) {
    if (currentTool === 'eraser') {
        ctx.clearRect(x, y, 1, 1);
    } else {
        ctx.fillStyle = currentColor;
        ctx.fillRect(x, y, 1, 1);
    }

    queuePixel(x, y);
}


// Balde de preenchimento
function floodFill(startX, startY) {
    const image = ctx.getImageData(
        0, 0, canvasWidth, canvasHeight
    );

    const pixels = image.data;

    const startIndex = (startY * canvasWidth + startX) * 4;

    const targetColor = [
        pixels[startIndex],
        pixels[startIndex + 1],
        pixels[startIndex + 2],
        pixels[startIndex + 3]
    ];

    const fillColor = hexToRgba(currentColor);

    if (
        targetColor.every((value, index) =>
            value === fillColor[index]
        )
    ) {
        return;
    }

    const stack = [[startX, startY]];

    while (stack.length > 0) {
        const [x, y] = stack.pop();

        if (
            x < 0 || x >= canvasWidth ||
            y < 0 || y >= canvasHeight
        ) {
            continue;
        }

        const index = (y * canvasWidth + x) * 4;

        const matches = targetColor.every(
            (value, i) => pixels[index + i] === value
        );

        if (!matches) continue;

        pixels[index] = fillColor[0];
        pixels[index + 1] = fillColor[1];
        pixels[index + 2] = fillColor[2];
        pixels[index + 3] = fillColor[3];

        stack.push(
            [x + 1, y],
            [x - 1, y],
            [x, y + 1],
            [x, y - 1]
        );
    }

    ctx.putImageData(image, 0, 0);

    const after = ctx.getImageData(0, 0, canvasWidth, canvasHeight);
    queueImageDiff(before, after);
}


function hexToRgba(hex) {
    const value = hex.replace('#', '');

    return [
        parseInt(value.substring(0, 2), 16),
        parseInt(value.substring(2, 4), 16),
        parseInt(value.substring(4, 6), 16),
        255
    ];
}


// Eventos do canvas
canvas.addEventListener('pointerdown', event => {
    event.preventDefault();

    const { x, y } = getPixelPosition(event);

    saveUndoState();

    if (currentTool === 'fill') {
        floodFill(x, y);
        return;
    }

    isDrawing = true;
    canvas.setPointerCapture(event.pointerId);

    paintPixel(x, y);
});


canvas.addEventListener('pointermove', event => {
    if (!isDrawing) return;

    const { x, y } = getPixelPosition(event);

    paintPixel(x, y);
});


function stopDrawing() {
    isDrawing = false;
}

canvas.addEventListener('pointerup', stopDrawing);
canvas.addEventListener('pointercancel', stopDrawing);
canvas.addEventListener('lostpointercapture', stopDrawing);


// Limpar canvas
clearButton.addEventListener('click', () => {
    saveUndoState();

    const before = ctx.getImageData(
        0, 0, canvasWidth, canvasHeight
    );

    ctx.clearRect(
        0, 0, canvasWidth, canvasHeight
    );

    const after = ctx.getImageData(
        0, 0, canvasWidth, canvasHeight
    );

    queueImageDiff(before, after);
});


// Finalizar desenho
finishButton.addEventListener('click', async () => {
    finishButton.disabled = true;
    finishButton.textContent = 'ENVIANDO DESENHO...';

    const pngData = canvas.toDataURL('image/png');

    const { data, error } = await supabase.rpc(
        'submit_completed_drawing',
        {
            p_participant_id: participantId,
            p_connection_token: connectionToken,
            p_png_data: pngData
        }
    );

    if (error || !data) {
        finishButton.disabled = false;
        finishButton.textContent = '✓ Finalizar desenho';

        editorMessage.textContent = error
            ? error.message
            : 'Não foi possível finalizar o desenho.';

        return;
    }

    clearInterval(timerInterval);
    clearInterval(sessionCheckInterval);
    clearInterval(drawingHeartbeatInterval);
    drawingHeartbeatInterval = null;

    editorScreen.classList.add('hidden');
    inactiveScreen.classList.remove('hidden');

    inactiveTitle.textContent = 'DESENHO FINALIZADO!';
    inactiveMessage.textContent ='Seu desenho foi enviado com sucesso. Obrigado por participar!';

    localStorage.removeItem('kds_nickname');
    localStorage.removeItem('kds_participant_id');
    localStorage.removeItem('kds_connection_token');

    sessionStorage.removeItem('kds_nickname');
    sessionStorage.removeItem('kds_participant_id');
    sessionStorage.removeItem('kds_connection_token');

    stopPixelSync();
    pixelSyncQueue.clear();
});


// Retorna à fila
returnToLobbyButton.addEventListener('click', () => {
    window.location.href = '/';
});

// Cronômetro
function updateSessionTimer() {
    if (!session) return;

    const remaining = Math.max(
        0,
        Math.floor(
            (new Date(session.ends_at).getTime() - Date.now()) / 1000
        )
    );

    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    drawingTimer.textContent =
        `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}


// Monitoramento
function startSessionMonitoring() {
    timerInterval = setInterval(updateSessionTimer, 1000);

    sessionCheckInterval = setInterval(async () => {
        const updatedSession = await getActiveSession();

        if (!updatedSession) {
            clearInterval(timerInterval);
            clearInterval(sessionCheckInterval);
            showInactiveScreen();
            return;
        }

        session = updatedSession;

    }, 3000);
}

function startDrawingHeartbeat() {
    if (drawingHeartbeatInterval) {
        clearInterval(drawingHeartbeatInterval);
    }

    drawingHeartbeatInterval = setInterval(async () => {
        const { data, error } = await supabase.rpc(
            'heartbeat_drawing',
            {
                p_participant_id: participantId,
                p_connection_token: connectionToken
            }
        );

        if (error) {
            console.error('[KDS] Erro no heartbeat:', error);
            return;
        }

        if (data !== true) {
            clearInterval(drawingHeartbeatInterval);
            drawingHeartbeatInterval = null;

            if (timerInterval) clearInterval(timerInterval);
            if (sessionCheckInterval) clearInterval(sessionCheckInterval);

            showInactiveScreen();
        }
    }, 3000);
}

window.addEventListener('online', async () => {
    console.log('[KDS] Conexão restaurada!');

    if (!session) return;

    const { data, error } = await supabase.rpc(
        'heartbeat_drawing',
        {
            p_participant_id: participantId,
            p_connection_token: connectionToken
        }
    );

    if (error) {
        console.error('[KDS] Falha ao reconectar:', error);
        return;
    }

    if (data === true) {
        console.log('[KDS] Sessão recuperada!');
    } else {
        console.log('[KDS] A sessão não está mais disponível.');

        if (timerInterval) clearInterval(timerInterval);
        if (sessionCheckInterval) clearInterval(sessionCheckInterval);

        showInactiveScreen();
    }
});

// Synchronization

function queuePixel(x, y) {
    const pixel = ctx.getImageData(x, y, 1, 1).data;

    pixelSyncQueue.set(`${x},${y}`, {
        x,
        y,
        rgba: [pixel[0], pixel[1], pixel[2], pixel[3]]
    });
}

function queueImageDiff(before, after) {
    const oldPixels = before.data;
    const newPixels = after.data;

    for (let y = 0; y < canvasHeight; y++) {
        for (let x = 0; x < canvasWidth; x++) {
            const index = (y * canvasWidth + x) * 4;

            let changed = false;

            for (let channel = 0; channel < 4; channel++) {
                if (oldPixels[index + channel] !== newPixels[index + channel]) {
                    changed = true;
                    break;
                }
            }

            if (changed) {
                pixelSyncQueue.set(`${x},${y}`, {
                    x,
                    y,
                    rgba: [
                        newPixels[index],
                        newPixels[index + 1],
                        newPixels[index + 2],
                        newPixels[index + 3]
                    ]
                });
            }
        }
    }
}

async function flushPixelSync() {
    if (pixelSyncSending || pixelSyncQueue.size === 0) return;

    pixelSyncSending = true;

    const batch = Array.from(pixelSyncQueue.values()).slice(0, 512);

    batch.forEach(pixel => {
        pixelSyncQueue.delete(`${pixel.x},${pixel.y}`);
    });

    try {
        const { error } = await supabase.rpc(
            'participant_broadcast_pixel_batch',
            {
                p_participant_id: participantId,
                p_connection_token: connectionToken,
                p_pixels: batch
            }
            
        );
        console.log(
        '[KDS Sync] Lote enviado:',
        batch.length,
        'pixels'
    );

        if (error) {
            console.error('[KDS Sync] Erro ao transmitir pixels:', error);

            // Recoloca na fila sem sobrescrever alterações mais recentes.
            batch.forEach(pixel => {
                const key = `${pixel.x},${pixel.y}`;

                if (!pixelSyncQueue.has(key)) {
                    pixelSyncQueue.set(key, pixel);
                }
            });
        }
    } catch (error) {
        console.error('[KDS Sync] Falha de conexão:', error);

        batch.forEach(pixel => {
            const key = `${pixel.x},${pixel.y}`;

            if (!pixelSyncQueue.has(key)) {
                pixelSyncQueue.set(key, pixel);
            }
        });
    } finally {
        pixelSyncSending = false;
    }
}

function startPixelSync() {
    if (pixelSyncInterval) {
        clearInterval(pixelSyncInterval);
    }

    pixelSyncQueue.clear();

    pixelSyncInterval = setInterval(flushPixelSync, 100);
}

function stopPixelSync() {
    if (pixelSyncInterval) {
        clearInterval(pixelSyncInterval);
        pixelSyncInterval = null;
    }
}


initialize();
