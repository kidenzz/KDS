
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_KEY
);

// ELEMENTOS
const loginScreen = document.getElementById('login-screen');
const adminScreen = document.getElementById('admin-screen');

const loginForm = document.getElementById('login-form');
const loginButton = document.getElementById('login-button');
const loginError = document.getElementById('login-error');

const logoutButton = document.getElementById('logout-button');
const refreshButton = document.getElementById('refresh-button');

const queueList = document.getElementById('queue-list');
const bansList = document.getElementById('bans-list');

const adminMessage = document.getElementById('admin-message');

const sessionDuration = document.getElementById('session-duration');
const startSessionButton = document.getElementById('start-session-button');
const activeSessionInfo = document.getElementById('active-session-info');

const interruptSessionButton = document.getElementById('interrupt-session-button');
const sessionTimer = document.getElementById('session-timer');

const liveCanvas = document.getElementById('live-drawing-canvas');
const liveViewport = document.getElementById('live-canvas-viewport');
const livePanel = document.getElementById('live-drawing-panel');

const zoomLevel = document.getElementById('zoom-level');

const zoomInButton = document.getElementById('zoom-in-button');
const zoomOutButton = document.getElementById('zoom-out-button');
const zoomResetButton = document.getElementById('zoom-reset-button');
const fullscreenButton = document.getElementById('zoom-fullscreen-button');

const liveCtx = liveCanvas.getContext('2d');
const liveStatus = document.getElementById('live-drawing-status');
const liveInfo = document.getElementById('live-drawing-info');

let liveDrawingChannel = null;
let monitoredSessionId = null;
let liveDrawingVersion = 0;
let liveSnapshotLoaded = false;
let pendingPixelEvents = [];

let activeSessionEndsAt = null;
let sessionRefreshInterval = null;
let sessionTimerInterval = null;

let cleanupInterval = null;
let queueInterval = null;

let pixelSize = 16;

const MIN_PIXEL_SIZE = 2;
const MAX_PIXEL_SIZE = 64;
const ZOOM_STEP = 2;

const completedDrawingsList = document.getElementById(
    'completed-drawings-list'
);

const refreshDrawingsButton = document.getElementById(
    'refresh-drawings-button'
);


// --------------------------------
// MENSAGENS
// --------------------------------

function showMessage(message, isError = false) {
    adminMessage.textContent = message;
    adminMessage.style.color = isError ? '#ff7777' : '#83e6a0';

    setTimeout(() => {
        adminMessage.textContent = '';
    }, 5000);
}


// --------------------------------
// AUTENTICAÇÃO
// --------------------------------

async function verifyAdmin() {
    const { data, error } = await supabase.rpc('is_kds_admin');

    if (error || data !== true) {
        await supabase.auth.signOut();

        loginScreen.classList.remove('hidden');
        adminScreen.classList.add('hidden');

        loginError.textContent = 'Você não possui permissão administrativa.';
        return false;
    }

    loginScreen.classList.add('hidden');
    adminScreen.classList.remove('hidden');

    loginError.textContent = '';

    startAdminLoops();
    startSessionMonitoring();

    return true;
}


loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    loginButton.disabled = true;
    loginButton.textContent = 'ENTRANDO...';

    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    const { error } = await supabase.auth.signInWithPassword({
        email,
        password
    });

    if (error) {
        loginError.textContent = error.message;
        loginButton.disabled = false;
        loginButton.textContent = 'ENTRAR';
        return;
    }

    const success = await verifyAdmin();

    if (!success) {
        loginButton.disabled = false;
        loginButton.textContent = 'ENTRAR';
    }
});


logoutButton.addEventListener('click', async () => {
    stopAdminLoops();

    await supabase.auth.signOut();

    adminScreen.classList.add('hidden');
    loginScreen.classList.remove('hidden');

    loginButton.disabled = false;
    loginButton.textContent = 'ENTRAR';
});


// --------------------------------
// ABAS
// --------------------------------

document.querySelectorAll('.tab-button').forEach(button => {
    button.addEventListener('click', () => {
        const selectedTab = button.dataset.tab;

        document.querySelectorAll('.tab-button').forEach(tab => {
            tab.classList.toggle('active', tab === button);
        });

        document.querySelectorAll('.admin-tab').forEach(tab => {
            tab.classList.add('hidden');
        });

        document.getElementById(`${selectedTab}-tab`)
            .classList.remove('hidden');

        if (selectedTab === 'moderation') {
            loadBans();
        }
        if (tabName === 'drawings') {
            loadCompletedDrawings();
        }
    });
});


// --------------------------------
// FILA DE PARTICIPANTES
// --------------------------------

async function loadQueue() {
    const { data, error } = await supabase.rpc(
        'admin_get_waiting_participants'
    );

    if (error) {
        queueList.textContent = 'Erro ao carregar a fila: ' + error.message;
        return;
    }

    queueList.replaceChildren();

    if (!data || data.length === 0) {
        queueList.textContent = 'Não há participantes aguardando.';
        return;
    }

    data.forEach(participant => {
        const card = document.createElement('article');
        card.className = 'admin-player-card';

        const info = document.createElement('div');
        info.className = 'admin-player-info';

        const nickname = document.createElement('strong');
        nickname.textContent = participant.nickname;

        const joined = document.createElement('small');
        joined.textContent =
            'Entrou: ' + new Date(participant.joined_at).toLocaleTimeString();

        info.append(nickname, joined);

        const actions = document.createElement('div');
        actions.className = 'admin-player-actions';

        const kickButton = createActionButton('KICK', 'kick-button');
        const tempBanButton = createActionButton('BAN TEMP.', 'temp-ban-button');
        const permanentBanButton = createActionButton('BAN PERMANENTE', 'permanent-ban-button');

        kickButton.addEventListener('click', () => {
            kickParticipant(participant);
        });

        tempBanButton.addEventListener('click', () => {
            banParticipant(participant, false);
        });

        permanentBanButton.addEventListener('click', () => {
            banParticipant(participant, true);
        });

        actions.append(
            kickButton,
            tempBanButton,
            permanentBanButton
        );

        card.append(info, actions);
        queueList.append(card);
    });
}


function createActionButton(label, className) {
    const button = document.createElement('button');

    button.textContent = label;
    button.className = className;

    return button;
}


// --------------------------------
// KICK
// --------------------------------

async function kickParticipant(participant) {
    const confirmed = confirm(
        `Deseja expulsar ${participant.nickname} da sala?`
    );

    if (!confirmed) return;

    const { data, error } = await supabase.rpc(
        'admin_remove_participant',
        {
            p_participant_id: participant.participant_id
        }
    );

    if (error) {
        showMessage(error.message, true);
        return;
    }

    if (!data) {
        showMessage('Participante não encontrado.', true);
        return;
    }

    showMessage(`${participant.nickname} foi expulso.`);
    await loadQueue();
}


// --------------------------------
// BANIMENTO
// --------------------------------

async function banParticipant(participant, permanent) {
    let duration = null;

    if (!permanent) {
        const answer = prompt(
            'Duração do banimento em minutos:\n\n' +
            '5 = 5 minutos\n' +
            '30 = 30 minutos\n' +
            '60 = 1 hora\n' +
            '1440 = 24 horas'
        );

        if (answer === null) return;

        duration = Number(answer);

        if (!Number.isInteger(duration) || duration <= 0) {
            showMessage('Duração inválida.', true);
            return;
        }
    }

    const reason = prompt('Motivo do banimento:');

    if (reason === null) return;

    const confirmation = confirm(
        permanent
            ? `Aplicar banimento permanente em ${participant.nickname}?`
            : `Banir ${participant.nickname} por ${duration} minutos?`
    );

    if (!confirmation) return;

    const { error } = await supabase.rpc(
        'admin_ban_participant',
        {
            p_participant_id: participant.participant_id,
            p_reason: reason.trim() || 'Sem motivo informado',
            p_duration_minutes: duration
        }
    );

    if (error) {
        showMessage(error.message, true);
        return;
    }

    showMessage(
        permanent
            ? `${participant.nickname} recebeu banimento permanente.`
            : `${participant.nickname} foi banido por ${duration} minutos.`
    );

    await loadQueue();
    await loadBans();
}


// --------------------------------
// LISTA DE BANIMENTOS
// --------------------------------

async function loadBans() {
    const { data, error } = await supabase.rpc('admin_get_bans');

    if (error) {
        bansList.textContent = 'Erro ao carregar banimentos: ' + error.message;
        return;
    }

    bansList.replaceChildren();

    if (!data || data.length === 0) {
        bansList.textContent = 'Nenhum banimento registrado.';
        return;
    }

    data.forEach(ban => {
        const card = document.createElement('article');
        card.className = 'admin-ban-card';

        const info = document.createElement('div');
        info.className = 'admin-player-info';

        const nickname = document.createElement('strong');
        nickname.textContent = ban.nickname;

        const reason = document.createElement('small');
        reason.textContent = 'Motivo: ' + ban.reason;

        const date = document.createElement('small');
        date.textContent =
            'Criado em: ' + new Date(ban.created_at).toLocaleString();

        const status = document.createElement('small');

        let active = !ban.revoked_at &&
            (!ban.expires_at || new Date(ban.expires_at) > new Date());

        if (ban.revoked_at) {
            status.textContent = 'Status: Revogado';
        } else if (!active) {
            status.textContent = 'Status: Expirado';
        } else if (!ban.expires_at) {
            status.textContent = 'Status: Permanente';
        } else {
            status.textContent =
                'Expira em: ' + new Date(ban.expires_at).toLocaleString();
        }

        info.append(nickname, reason, date, status);

        const actions = document.createElement('div');
        actions.className = 'admin-player-actions';

        if (active) {
            const revokeButton = createActionButton(
                'DESBANIR',
                'unban-button'
            );

            revokeButton.addEventListener('click', () => {
                revokeBan(ban);
            });

            actions.append(revokeButton);
        }

        card.append(info, actions);
        bansList.append(card);
    });
}


// --------------------------------
// DESBANIR
// --------------------------------

async function revokeBan(ban) {
    const confirmed = confirm(
        `Deseja remover o banimento de ${ban.nickname}?`
    );

    if (!confirmed) return;

    const { data, error } = await supabase.rpc(
        'admin_revoke_ban',
        {
            p_ban_id: ban.ban_id
        }
    );

    if (error) {
        showMessage(error.message, true);
        return;
    }

    if (!data) {
        showMessage('Banimento não encontrado ou já revogado.', true);
        return;
    }

    showMessage(`Banimento de ${ban.nickname} removido.`);

    await loadBans();
}


// --------------------------------
// LIMPEZA E ATUALIZAÇÃO AUTOMÁTICA
// --------------------------------

async function cleanupDisconnectedParticipants() {
    const { data, error } = await supabase.rpc(
        'cleanup_disconnected_participants'
    );

    if (error) {
        console.error('Erro na limpeza:', error.message);
        return;
    }

    if (data > 0) {
        console.log(`${data} participante(s) desconectado(s) removido(s).`);
        await loadQueue();
    }
}


function startAdminLoops() {
    stopAdminLoops();

    loadQueue();
    loadBans();
    cleanupDisconnectedParticipants();

    queueInterval = setInterval(loadQueue, 3000);
    cleanupInterval = setInterval(
        cleanupDisconnectedParticipants,
        3000
    );
}


function stopAdminLoops() {
    if (queueInterval) {
        clearInterval(queueInterval);
        queueInterval = null;
    }

    if (cleanupInterval) {
        clearInterval(cleanupInterval);
        cleanupInterval = null;
    }
}


// --------------------------------
// INICIALIZAÇÃO
// --------------------------------

async function initialize() {
    const { data, error } = await supabase.auth.getSession();

    if (error || !data.session) {
        loginScreen.classList.remove('hidden');
        adminScreen.classList.add('hidden');
        return;
    }

    await verifyAdmin();
}

refreshButton.addEventListener('click', async () => {
    await loadQueue();
    showMessage('Fila atualizada.');
});

// --------------------------------
// SORTEIO ALEATÓRIO
// --------------------------------

async function startRandomSession(durationMinutes) {
    startSessionButton.disabled = true;
    startSessionButton.textContent = 'SORTEANDO...';

    const { data, error } = await supabase.rpc(
        'admin_start_random_session',
        {
            p_duration_minutes: durationMinutes
        }
    );

    startSessionButton.disabled = false;
    startSessionButton.textContent = 'SORTEAR PARTICIPANTE';

    if (error) {
        showMessage(error.message, true);
        return;
    }

    if (!data || data.length === 0) {
        showMessage('Não foi possível iniciar a rodada.', true);
        return;
    }

    const participant = data[0];
    interruptSessionButton.hidden = false;

    const endTime = new Date(
        participant.ends_at
    ).toLocaleTimeString('pt-BR');

    showMessage(`${participant.nickname} foi sorteado!`);

    await refreshActiveSession();
}

startSessionButton.addEventListener('click', () => {
    const duration = Number(sessionDuration.value);

    startRandomSession(duration);
});

// --------------------------------
// INTERROMPER SESSÃO
// --------------------------------

async function interruptActiveSession() {
    const confirmed = confirm(
        'Deseja interromper o desenho atual e devolver o participante à fila?'
    );

    if (!confirmed) return;

    interruptSessionButton.disabled = true;

    const { data, error } = await supabase.rpc(
        'admin_interrupt_active_session'
    );

    interruptSessionButton.disabled = false;

    if (error) {
        showMessage(error.message, true);
        return;
    }

    if (!data) {
        showMessage('Não existe uma rodada ativa.', true);
        return;
    }

    activeSessionInfo.textContent =
        'Rodada interrompida. Participante devolvido à fila.';

    interruptSessionButton.hidden = true;

    showMessage('Desenho interrompido com sucesso!');

    activeSessionEndsAt = null;

    await refreshActiveSession();
    console.log('[KDS] Refresh após sorteio concluído.');
}

interruptSessionButton.addEventListener(
    'click',
    interruptActiveSession
);

// --------------------------------
// ATUALIZAR SESSÃO
// --------------------------------

async function refreshActiveSession() {
    // Primeiro, encerra uma eventual sessão expirada.
    const { error: finishError } = await supabase.rpc(
        'admin_finish_expired_session'
    );

    if (finishError) {
        showMessage(finishError.message, true);
        return;
    }

    // Depois, recupera a sessão que continua ativa.
    const { data, error } = await supabase.rpc(
        'admin_get_active_session'
    );

    if (error) {
        showMessage(error.message, true);
        return;
    }

    if (!data || data.length === 0) {
        activeSessionEndsAt = null;
        await stopLiveDrawingMonitor();

        activeSessionInfo.textContent =
            'Nenhuma rodada iniciada.';

        sessionTimer.textContent = '--:--';

        interruptSessionButton.hidden = true;
        startSessionButton.disabled = false;

        return;
    }

    const session = data[0];
    await setupLiveDrawing(session);

    activeSessionEndsAt = new Date(session.ends_at);

    activeSessionInfo.textContent =
        `${session.nickname} está desenhando!`;

    interruptSessionButton.hidden = false;
    startSessionButton.disabled = true;

    updateSessionTimer();
    await loadQueue();
}


function updateSessionTimer() {
    if (!activeSessionEndsAt) {
        sessionTimer.textContent = '--:--';
        return;
    }

    const remaining = Math.max(
        0,
        Math.floor(
            (activeSessionEndsAt.getTime() - Date.now()) / 1000
        )
    );

    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    sessionTimer.textContent =
        `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}


function startSessionMonitoring() {
    if (sessionRefreshInterval) {
        clearInterval(sessionRefreshInterval);
    }

    if (sessionTimerInterval) {
        clearInterval(sessionTimerInterval);
    }

    refreshActiveSession();

    // Consulta o banco a cada 3 segundos.
    sessionRefreshInterval = setInterval(
        refreshActiveSession,
        3000
    );

    // Atualiza o cronômetro visual a cada segundo.
    sessionTimerInterval = setInterval(
        updateSessionTimer,
        1000
    );
}

// --------------------------------
// CARREGAR DESENHO
// --------------------------------
async function loadCompletedDrawings() {
    completedDrawingsList.textContent = 'Carregando desenhos...';

    const { data, error } = await supabase.rpc(
        'admin_get_completed_drawings'
    );

    if (error) {
        completedDrawingsList.textContent = error.message;
        return;
    }

    completedDrawingsList.replaceChildren();

    if (!data || data.length === 0) {
        completedDrawingsList.textContent =
            'Nenhum desenho finalizado ainda.';
        return;
    }

    data.forEach(drawing => {
        const card = document.createElement('div');
        card.className = 'player-card';

        const info = document.createElement('div');
        info.className = 'player-info';

        const name = document.createElement('strong');
        name.textContent = drawing.nickname;

        const details = document.createElement('p');
        details.textContent =
            `${drawing.canvas_width} × ${drawing.canvas_height} pixels`;

        const date = document.createElement('small');
        date.textContent = new Date(
            drawing.created_at
        ).toLocaleString('pt-BR');

        info.append(name, details, date);

        const downloadButton = document.createElement('button');
        downloadButton.className = 'action-button';
        downloadButton.textContent = 'EXPORTAR PNG';

        downloadButton.addEventListener('click', () => {
            const link = document.createElement('a');

            const safeNickname = drawing.nickname
                .replace(/[^a-z0-9_-]/gi, '_');

            link.download =
                `KDS_${safeNickname}_${drawing.canvas_width}x${drawing.canvas_height}.png`;

            link.href = drawing.png_data;

            link.click();
        });

        card.append(info, downloadButton);

        completedDrawingsList.appendChild(card);
    });
}
refreshDrawingsButton.addEventListener(
    'click',
    loadCompletedDrawings
);

// --------------------------------
// LIVE CANVAS
// --------------------------------
function updateZoom() {
    if (!liveCanvas.width || !liveCanvas.height) return;

    liveCanvas.style.width =
        `${liveCanvas.width * pixelSize}px`;

    liveCanvas.style.height =
        `${liveCanvas.height * pixelSize}px`;

    zoomLevel.textContent = `${pixelSize} px/pixel`;
}

function changeZoom(amount) {
    const oldSize = pixelSize;

    pixelSize = Math.max(
        MIN_PIXEL_SIZE,
        Math.min(MAX_PIXEL_SIZE, pixelSize + amount)
    );

    if (oldSize === pixelSize) return;

    // Preserva aproximadamente o ponto central da visualização.
    const centerX =
        (liveViewport.scrollLeft + liveViewport.clientWidth / 2) /
        (liveCanvas.width * oldSize);

    const centerY =
        (liveViewport.scrollTop + liveViewport.clientHeight / 2) /
        (liveCanvas.height * oldSize);

    updateZoom();

    liveViewport.scrollLeft =
        centerX * liveCanvas.width * pixelSize -
        liveViewport.clientWidth / 2;

    liveViewport.scrollTop =
        centerY * liveCanvas.height * pixelSize -
        liveViewport.clientHeight / 2;
}

function fitCanvas() {
    if (!liveCanvas.width || !liveCanvas.height) return;

    const availableWidth = liveViewport.clientWidth - 32;
    const availableHeight = liveViewport.clientHeight - 32;

    const fitSize = Math.floor(Math.min(
        availableWidth / liveCanvas.width,
        availableHeight / liveCanvas.height
    ));

    pixelSize = Math.max(1, Math.min(MAX_PIXEL_SIZE, fitSize));

    updateZoom();

    liveViewport.scrollLeft = 0;
    liveViewport.scrollTop = 0;
}

zoomInButton.addEventListener('click', () => {
    changeZoom(ZOOM_STEP);
});

zoomOutButton.addEventListener('click', () => {
    changeZoom(-ZOOM_STEP);
});

zoomResetButton.addEventListener('click', fitCanvas);

fullscreenButton.addEventListener('click', async () => {
    try {
        if (!document.fullscreenElement) {
            await livePanel.requestFullscreen();
        } else {
            await document.exitFullscreen();
        }
    } catch (error) {
        console.error('Erro ao alternar tela cheia:', error);
    }
});

document.addEventListener('fullscreenchange', () => {
    fullscreenButton.textContent =
        document.fullscreenElement === livePanel
            ? '⛶ Sair da tela cheia'
            : '⛶ Tela cheia';
});

// Zoom utilizando a roda do mouse.
liveViewport.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return;

    event.preventDefault();

    changeZoom(event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
}, { passive: false });

updateZoom();

function applyPixelBatch(pixels) {
    for (const pixel of pixels) {
        const [r, g, b, a] = pixel.rgba;

        const imageData = new ImageData(
            new Uint8ClampedArray([r, g, b, a]),
            1,
            1
        );

        liveCtx.putImageData(imageData, pixel.x, pixel.y);
    }
}

async function loadDrawingSnapshot(sessionId) {
    const { data, error } = await supabase.rpc(
        'admin_get_drawing_snapshot'
    );

    if (error) {
        console.error('[KDS Monitor] Erro ao recuperar desenho:', error);
        liveStatus.textContent = 'Erro ao carregar o desenho.';
        return false;
    }

    const snapshot = data?.find(
        item => item.session_id === sessionId
    );

    if (!snapshot) {
        console.warn('[KDS Monitor] Snapshot não encontrado.');
        return false;
    }

    liveCanvas.width = snapshot.canvas_width;
    liveCanvas.height = snapshot.canvas_height;

    liveCtx.clearRect(
        0,
        0,
        liveCanvas.width,
        liveCanvas.height
    );

    for (const [position, rgba] of Object.entries(snapshot.pixels || {})) {
        const [x, y] = position.split(',').map(Number);

        const imageData = new ImageData(
            new Uint8ClampedArray(rgba),
            1,
            1
        );

        liveCtx.putImageData(imageData, x, y);
    }

    liveDrawingVersion = Number(snapshot.version);
    liveInfo.textContent =
        `${snapshot.nickname} · ${snapshot.canvas_width} × ${snapshot.canvas_height}`;

    liveStatus.textContent = 'Recebendo desenho em tempo real...';

    updateZoom();

    return true;
}

async function setupLiveDrawing(session) {
    console.log('[KDS] Configurando monitor:', session.session_id);
    if (monitoredSessionId === session.session_id) {
        return;
    }

    await stopLiveDrawingMonitor();

    monitoredSessionId = session.session_id;
    liveSnapshotLoaded = false;
    pendingPixelEvents = [];
    liveDrawingVersion = 0;

    liveStatus.textContent =
        `Conectando ao desenho de ${session.nickname}...`;

    const topic = `kds:drawing:${session.session_id}`;

    const channel = supabase.channel(topic, {
        config: {
            private: true
        }
    });

    liveDrawingChannel = channel;

    channel.on(
        'broadcast',
        { event: 'pixel_batch' },
        ({ payload }) => {
            if (session.session_id !== monitoredSessionId) return;

            if (!liveSnapshotLoaded) {
                pendingPixelEvents.push(payload);
                return;
            }

            processLivePixelEvent(payload);
        }
    );

    channel.on(
    'broadcast',
    { event: 'canvas_ready' },
    async ({ payload }) => {
        if (session.session_id !== monitoredSessionId) return;

        console.log(
            '[KDS Monitor] Canvas configurado:',
            payload.width,
            'x',
            payload.height
        );

        const success = await loadDrawingSnapshot(session.session_id);

        if (success) {
            liveSnapshotLoaded = true;
            updateZoom();
        }
    }
);

    channel.subscribe(async status => {
        console.log('[KDS Realtime] Status:', status);
        if (status === 'SUBSCRIBED') {
            if (session.session_id !== monitoredSessionId) return;

            const success = await loadDrawingSnapshot(session.session_id);

            if (!success) return;

            liveSnapshotLoaded = true;

            pendingPixelEvents.sort(
                (a, b) => Number(a.version) - Number(b.version)
            );

            for (const event of pendingPixelEvents) {
                processLivePixelEvent(event);
            }

            pendingPixelEvents = [];
        }

        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            liveStatus.textContent =
                'Erro na conexão com o desenho.';
        }
    });
}

function processLivePixelEvent(payload) {
    if (payload.session_id !== monitoredSessionId) return;

    const version = Number(payload.version);

    if (version <= liveDrawingVersion) return;

    if (version !== liveDrawingVersion + 1) {
        console.warn('[KDS Monitor] Versão perdida. Recuperando snapshot...');
        recoverLiveDrawing();
        return;
    }
    console.log(
    '[KDS Monitor] Lote recebido:',
    payload.version,
    payload.pixels.length,
    'pixels'
);

    applyPixelBatch(payload.pixels);

    liveDrawingVersion = version;
}

async function recoverLiveDrawing() {
    if (!monitoredSessionId) return;

    const sessionId = monitoredSessionId;

    liveSnapshotLoaded = false;

    const success = await loadDrawingSnapshot(sessionId);

    if (!success || sessionId !== monitoredSessionId) return;

    liveSnapshotLoaded = true;

    pendingPixelEvents.sort(
        (a, b) => Number(a.version) - Number(b.version)
    );

    const events = pendingPixelEvents;
    pendingPixelEvents = [];

    for (const event of events) {
        processLivePixelEvent(event);
    }

    updateZoom();
}

async function stopLiveDrawingMonitor() {
    if (liveDrawingChannel) {
        await supabase.removeChannel(liveDrawingChannel);
        liveDrawingChannel = null;
    }

    monitoredSessionId = null;
    liveSnapshotLoaded = false;
    liveDrawingVersion = 0;
    pendingPixelEvents = [];

    liveCanvas.width = 0;
    liveCanvas.height = 0;

    liveStatus.textContent = 'Aguardando participante...';
    liveInfo.textContent = '';
}

initialize();
