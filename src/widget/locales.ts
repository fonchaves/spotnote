import type { SpotnoteErrorCode, SpotnoteLabels, SpotnoteLocale } from './types.js';

export const PT_BR_LABELS: SpotnoteLabels = {
  inspectButton: 'Anotar',
  inspectActiveButton: 'Selecionando...',
  inspectBanner: 'Clique ou toque em um elemento para anotar (Esc para cancelar)',
  panelTitle: 'Notas',
  openListAriaLabel: 'Abrir lista de notas',
  emptyState: 'Nenhuma nota ainda. Clique em "Anotar" e selecione um elemento.',
  composerTitle: 'Nova nota',
  composerPlaceholder: 'Descreva o problema ou sugestão para este elemento...',
  saveButton: 'Salvar',
  cancelButton: 'Cancelar',
  editButton: 'Editar',
  removeButton: 'Remover',
  locateButton: 'Destacar',
  sendButton: 'Enviar',
  sendingButton: 'Enviando...',
  retryButton: 'Tentar novamente',
  closeButton: 'Fechar',
  errorDefault: 'Não foi possível enviar as notas. O lote foi mantido para tentar novamente.',
  errorMessages: {
    UNAUTHORIZED: 'Sua sessão expirou ou você não está autenticado.',
    FORBIDDEN: 'Você não tem permissão para enviar notas neste aplicativo.',
    RATE_LIMITED: 'Muitos envios em sequência. Aguarde um momento e tente novamente.',
    PAYLOAD_TOO_LARGE: 'O lote de notas excede o tamanho máximo permitido.',
    VALIDATION_ERROR: 'Uma ou mais notas são inválidas. Revise e tente novamente.',
    UPSTREAM_TIMEOUT: 'O servidor demorou para responder. Tente novamente.',
    UPSTREAM_ERROR: 'Falha ao encaminhar as notas. Tente novamente.',
    SERVICE_UNAVAILABLE: 'Serviço temporariamente indisponível. Tente novamente.',
    NETWORK_ERROR: 'Erro de rede ao enviar as notas. Verifique sua conexão e tente novamente.',
    MISSING_ENDPOINT: 'O endpoint do Spotnote não foi configurado.',
  },
};

export const EN_LABELS: SpotnoteLabels = {
  inspectButton: 'Spotnote',
  inspectActiveButton: 'Inspecting...',
  inspectBanner: 'Click or tap an element to add a note (Esc to cancel)',
  panelTitle: 'Notes',
  openListAriaLabel: 'Open notes list',
  emptyState: 'No notes yet. Click "Spotnote" and pick an element.',
  composerTitle: 'New note',
  composerPlaceholder: 'Describe the issue or feedback for this element...',
  saveButton: 'Save',
  cancelButton: 'Cancel',
  editButton: 'Edit',
  removeButton: 'Remove',
  locateButton: 'Highlight',
  sendButton: 'Send',
  sendingButton: 'Sending...',
  retryButton: 'Retry',
  closeButton: 'Close',
  errorDefault: 'Could not send notes. Your batch was kept locally so you can retry.',
  errorMessages: {
    UNAUTHORIZED: 'Your session expired or you are not signed in.',
    FORBIDDEN: 'You do not have permission to submit notes in this app.',
    RATE_LIMITED: 'Too many submissions. Please wait a moment and try again.',
    PAYLOAD_TOO_LARGE: 'This batch exceeds the maximum allowed payload size.',
    VALIDATION_ERROR: 'One or more notes are invalid. Please review and try again.',
    UPSTREAM_TIMEOUT: 'The server timed out while forwarding your notes. Please retry.',
    UPSTREAM_ERROR: 'Failed to forward notes upstream. Please retry.',
    SERVICE_UNAVAILABLE: 'Service temporarily unavailable. Please retry.',
    NETWORK_ERROR: 'Network error while sending notes. Check your connection and retry.',
    MISSING_ENDPOINT: 'Spotnote endpoint is not configured.',
  },
};

export function resolveLabels(
  locale: SpotnoteLocale,
  overrides?: Partial<SpotnoteLabels>,
): SpotnoteLabels {
  const base = locale === 'en' ? EN_LABELS : PT_BR_LABELS;
  if (!overrides) {
    return base;
  }
  return {
    ...base,
    ...overrides,
    errorMessages: {
      ...base.errorMessages,
      ...overrides.errorMessages,
    },
  };
}

export function formatErrorMessage(
  labels: SpotnoteLabels,
  code?: SpotnoteErrorCode,
  retryAfterSeconds?: number,
): string {
  const baseMessage = (code && labels.errorMessages[code]) || labels.errorDefault;
  if (code === 'RATE_LIMITED' && retryAfterSeconds !== undefined && retryAfterSeconds > 0) {
    return `${baseMessage} (${retryAfterSeconds}s)`;
  }
  return baseMessage;
}
