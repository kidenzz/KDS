
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_KEY
);


function getOrCreateVisitorId() {
    let visitorId = localStorage.getItem('kds_visitor_id');

    if (!visitorId) {
        visitorId = crypto.randomUUID();
        localStorage.setItem('kds_visitor_id', visitorId);
    }

    return visitorId;
}

const visitorId = getOrCreateVisitorId();

const form = document.getElementById('join-form');
const nicknameInput = document.getElementById('nickname');
const joinButton = document.getElementById('join-button');
const errorMessage = document.getElementById('error-message');

const joinScreen = document.getElementById('join-screen');
const waitingScreen = document.getElementById('waiting-screen');
const playerName = document.getElementById('player-name');

let heartbeatInterval = null;
let redirectingToDrawing = false;
let sessionCheckInterval = null;

// Dados da conexão atual
const savedNickname =
    sessionStorage.getItem('kds_nickname') ||
    localStorage.getItem('kds_nickname');

const savedParticipantId =
    sessionStorage.getItem('kds_participant_id') ||
    localStorage.getItem('kds_participant_id');

const savedToken =
    sessionStorage.getItem('kds_connection_token') ||
    localStorage.getItem('kds_connection_token');

// Verifica se a conexão anterior ainda é válida
async function restoreSession() {
    if (!savedNickname || !savedParticipantId || !savedToken) {
        clearSession();
        return;
    }
    sessionStorage.setItem('kds_nickname', savedNickname);
    sessionStorage.setItem('kds_participant_id', savedParticipantId);
    sessionStorage.setItem('kds_connection_token', savedToken);

    const { data, error } = await supabase.rpc(
        'heartbeat_lobby',
        {
            p_participant_id: savedParticipantId,
            p_connection_token: savedToken
        }
    );

    if (error || data !== true) {
        clearSession();
        return;
    }

    showWaitingScreen(savedNickname);
    startHeartbeat();
    startSessionCheck();
}

// Envia um sinal ao servidor a cada 10 segundos
function startHeartbeat() {
    if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
    }

    heartbeatInterval = setInterval(async () => {
        const participantId = sessionStorage.getItem('kds_participant_id');
        const token = sessionStorage.getItem('kds_connection_token');

        if (!participantId || !token) return;

        const { data, error } = await supabase.rpc(
            'heartbeat_lobby',
            {
                p_participant_id: participantId,
                p_connection_token: token
            }
        );

        if (error || data !== true) {
            clearSession();
            location.reload();
        }
    }, 10000);
}

// Remove os dados locais da conexão
function clearSession() {
    if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
    }

    if (sessionCheckInterval) {
        clearInterval(sessionCheckInterval);
        sessionCheckInterval = null;
    }

    sessionStorage.removeItem('kds_nickname');
    sessionStorage.removeItem('kds_participant_id');
    sessionStorage.removeItem('kds_connection_token');

    localStorage.removeItem('kds_nickname');
    localStorage.removeItem('kds_participant_id');
    localStorage.removeItem('kds_connection_token');

    joinScreen.classList.remove('hidden');
    waitingScreen.classList.add('hidden');
}

// Entrada na fila
form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const nickname = nicknameInput.value.trim();
    if (!nickname) return;

    joinButton.disabled = true;
    joinButton.textContent = 'ENTRANDO...';
    errorMessage.textContent = '';

    // Token exclusivo desta conexão
    const connectionToken = crypto.randomUUID();

    const { data, error } = await supabase.rpc(
        'join_lobby',
        {
            p_nickname: nickname,
            p_connection_token: connectionToken,
            p_visitor_id: visitorId
        }
    );

    if (error) {
        errorMessage.textContent = error.message;
        joinButton.disabled = false;
        joinButton.textContent = 'ENTRAR NA FILA';
        return;
    }

    sessionStorage.setItem('kds_nickname', nickname);
    sessionStorage.setItem('kds_participant_id', data);
    sessionStorage.setItem('kds_connection_token', connectionToken);
    localStorage.setItem('kds_nickname', nickname);
    localStorage.setItem('kds_participant_id', data);
    localStorage.setItem('kds_connection_token', connectionToken);

    showWaitingScreen(nickname);
    startHeartbeat();
    startSessionCheck();
});


window.addEventListener('pagehide', () => {
    const participantId = sessionStorage.getItem('kds_participant_id');
    const token = sessionStorage.getItem('kds_connection_token');

    if (!participantId || !token) return;

    fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/leave_lobby`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': import.meta.env.VITE_SUPABASE_KEY
            },
            body: JSON.stringify({
                p_participant_id: participantId,
                p_connection_token: token
            }),
            keepalive: true
        }
    ).catch(() => {
        // O heartbeat e a limpeza automática serão o mecanismo reserva.
    });
});


// Exibe a tela de espera
function showWaitingScreen(nickname) {
    joinScreen.classList.add('hidden');
    waitingScreen.classList.remove('hidden');
    playerName.textContent = `Participante: ${nickname}`;
}

// Verifica a sessão ao carregar a página
restoreSession();

// checar sessão de desenho
async function checkActiveDrawingSession() {
    if (redirectingToDrawing) return;

    const participantId = sessionStorage.getItem('kds_participant_id') || localStorage.getItem('kds_participant_id');
    const token = sessionStorage.getItem('kds_connection_token') ||localStorage.getItem('kds_connection_token');

    if (!participantId || !token) {
        console.log('[KDS] Participante ou token ausente.');
        return;
    }

    console.log('[KDS] Verificando sessão...', participantId);

    const { data, error } = await supabase.rpc(
        'participant_get_active_session',
        {
            p_participant_id: participantId,
            p_connection_token: token
        }
    );

    if (error) {
        console.error('[KDS] Erro ao verificar sessão:', error);
        return;
    }

    console.log('[KDL] Resultado da consulta:', data);

    if (!data || data.length === 0) {
        console.log('[KDS] Nenhuma sessão ativa para este participante.');
        return;
    }

    console.log('[KDS] Participante autorizado! Redirecionando...');

    redirectingToDrawing = true;
    window.location.href = '/drawing.html';
}

function startSessionCheck() {
    if (sessionCheckInterval) {
        clearInterval(sessionCheckInterval);
    }

    checkActiveDrawingSession();

    sessionCheckInterval = setInterval(
        checkActiveDrawingSession,
        2000
    );
}