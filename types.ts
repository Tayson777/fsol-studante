
export type Turno = 'Manhã' | 'Tarde';

export interface Aluno {
  id: string;
  nome: string;
  bi: string;
  curso: string;
  local: string;
  inscricaoData: string; // ISO string
  turno: Turno;
  turma: number;
  whatsapp: string;
  responsavel: string;
  responsavelBI: string;
  foto: string; // base64 data URL
  pagamentos: (string | null)[]; // array of 3, ISO string date or null
}

export interface CurrentUser {
  name: string | null;
  bi: string | null;
}

export interface LastReceipt {
  receiptId: string;
  signatureHex: string;
  contentForSign: string;
  alunoId: string;
  timestamp: string; // ISO string
}

export interface AppState {
  alunos: Aluno[];
  alunoID: number;
  lastReceipt: LastReceipt | null;
  currentUser: CurrentUser;
}
