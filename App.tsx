
import React, { useState, useEffect, useMemo } from 'react';
import type { Aluno, AppState, Turno, LastReceipt } from './types';
import { CURSO_OPTIONS, SECRET_KEY, STORAGE_KEY, TURNO_OPTIONS } from './constants';
import { useLocalStorage } from './hooks/useLocalStorage';
import { hmacSha256Hex } from './services/cryptoService';
import { Button, Card, Input, Select } from './components/common';
import { CheckCircleIcon, ReceiptIcon, SearchIcon, UserPlusIcon, UsersIcon } from './components/icons';

// Make CDN libraries available on the window object for TypeScript
declare global {
  interface Window {
    jspdf: any;
    QRious: any;
  }
}

// --- UTILITY FUNCTIONS ---
const genUUID = () => (Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36)).toUpperCase();

const readFotoFile = (file: File): Promise<string> => {
  return new Promise(resolve => {
    if (!file) {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => resolve(e.target?.result as string || '');
    reader.readAsDataURL(file);
  });
};

const verificaPropina = (aluno: Aluno): 'Ativo' | 'Em dívida' => {
  const hoje = new Date();
  const inscr = new Date(aluno.inscricaoData);
  let diff = (hoje.getFullYear() - inscr.getFullYear()) * 12 + (hoje.getMonth() - inscr.getMonth()) + 1;
  if (diff > 3) diff = 3;
  if (diff < 1) diff = 1;
  return aluno.pagamentos[diff - 1] ? 'Ativo' : 'Em dívida';
};


export default function App() {
  const [appState, setAppState] = useLocalStorage<AppState>(STORAGE_KEY, {
    alunos: [],
    alunoID: 1,
    lastReceipt: null,
    currentUser: { name: null, bi: null },
  });

  const { alunos, alunoID, lastReceipt, currentUser } = appState;

  const [selectedAluno, setSelectedAluno] = useState<Aluno | null>(null);
  const [showTurmaInfo, setShowTurmaInfo] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const filteredAlunos = useMemo(() => {
    if (!courseFilter) {
        return alunos;
    }
    return alunos.filter(aluno => aluno.curso === courseFilter);
  }, [alunos, courseFilter]);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  };

  const handleLogin = (bi: string, name: string) => {
    setAppState(prev => ({ ...prev, currentUser: { name, bi } }));
  };
  
  const handleClearData = () => {
      if (window.confirm('Tem a certeza que quer apagar todos os dados locais? Esta ação é irreversível.')) {
          setAppState({
            alunos: [],
            alunoID: 1,
            lastReceipt: null,
            currentUser: { name: null, bi: null },
          });
          setSelectedAluno(null);
          setSearchQuery('');
          showToast('Todos os dados foram apagados.', 'success');
      }
  };

  const atribuirTurma = (turno: Turno): number => {
    const alunosTurno = alunos.filter(a => a.turno === turno);
    let turma = 1;
    while (alunosTurno.filter(a => a.turma === turma).length >= 10) {
      turma++;
    }
    return turma;
  };

  const handleAddAluno = async (formData: Omit<Aluno, 'id' | 'turma' | 'pagamentos' | 'responsavel' | 'responsavelBI' | 'foto'>, fotoFile?: File) => {
    if (!currentUser.name || !currentUser.bi) {
        showToast('Faça login como responsável antes de adicionar alunos.', 'error');
        return;
    }
    
    if (!formData.nome || !formData.bi || !formData.inscricaoData) {
        showToast('Preencha Nome, B.I. e data de inscrição.', 'error');
        return;
    }

    const isBiDuplicate = alunos.some(aluno => aluno.bi.trim().toLowerCase() === formData.bi.trim().toLowerCase());
    if (isBiDuplicate) {
        showToast('O B.I. inserido já está registado noutro aluno.', 'error');
        return;
    }

    const foto = fotoFile ? await readFotoFile(fotoFile) : '';
    const turma = atribuirTurma(formData.turno);
    const id = String(alunoID).padStart(3, '0');

    const novoAluno: Aluno = {
        ...formData,
        id,
        turma,
        foto,
        responsavel: currentUser.name,
        responsavelBI: currentUser.bi,
        pagamentos: [null, null, null],
    };

    setAppState(prev => ({
        ...prev,
        alunos: [...prev.alunos, novoAluno],
        alunoID: prev.alunoID + 1,
    }));

    setSelectedAluno(novoAluno);
    showToast(`Aluno ${novoAluno.nome} criado com ID: ${id}, Turma: ${turma}`, 'success');
  };

  const handleSearch = () => {
    if (!searchQuery) {
        setSelectedAluno(null);
        showToast('Escreva o nome do aluno para pesquisar.', 'error');
        return;
    }
    const found = alunos.find(a => a.nome.toLowerCase() === searchQuery.toLowerCase());
    if (found) {
        setSelectedAluno(found);
    } else {
        setSelectedAluno(null);
        showToast('Aluno não encontrado.', 'error');
    }
  };

  const handleRegisterPayment = (mes: number) => {
    if (!selectedAluno) {
      showToast('Pesquise e selecione um aluno primeiro.', 'error');
      return;
    }
    if (isNaN(mes) || mes < 1 || mes > 3) {
      showToast('Mês de pagamento inválido (deve ser 1, 2 ou 3).', 'error');
      return;
    }

    setAppState(prev => {
        const updatedAlunos = prev.alunos.map(a => {
            if (a.id === selectedAluno.id) {
                const newPagamentos = [...a.pagamentos];
                newPagamentos[mes - 1] = new Date().toISOString();
                const updatedAluno = { ...a, pagamentos: newPagamentos };
                setSelectedAluno(updatedAluno);
                return updatedAluno;
            }
            return a;
        });
        return { ...prev, alunos: updatedAlunos };
    });
    showToast(`Pagamento do mês ${mes} registrado para ${selectedAluno.nome}.`, 'success');
  };
  
  const handleGenerateReceipt = async () => {
    if (!selectedAluno) {
        showToast('Pesquise e selecione um aluno para gerar o recibo.', 'error');
        return;
    }

    const receiptId = genUUID();
    const timestamp = new Date().toLocaleString('pt-PT');
    const status = verificaPropina(selectedAluno);
    const mesesPagosArr = selectedAluno.pagamentos.map((p, i) => p ? `Mês ${i + 1}: Pago` : `Mês ${i + 1}: Em dívida`);

    const contentForSign = [
        `receiptId:${receiptId}`,
        `timestamp:${timestamp}`,
        `id:${selectedAluno.id}`,
        `bi:${selectedAluno.bi}`,
        `nome:${selectedAluno.nome}`,
        `curso:${selectedAluno.curso}`,
        `turno:${selectedAluno.turno}`,
        `turma:${selectedAluno.turma}`,
        `status:${status}`,
        `meses:${mesesPagosArr.join('|')}`,
        `responsavel:${selectedAluno.responsavel || 'N/A'}`,
        `responsavelBI:${selectedAluno.responsavelBI || 'N/A'}`,
    ].join(';');

    const signatureHex = await hmacSha256Hex(SECRET_KEY, contentForSign);

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: [80, 200] });

    doc.setFont('Courier', 'normal');
    doc.setFontSize(10);
    let y = 8;
    
    doc.setFontSize(12);
    doc.setFont('Courier', 'bold');
    doc.text("FSOL - Ferrosol", 10, y);
    doc.setFontSize(10);
    doc.setFont('Courier', 'normal');
    doc.text("Centro de Formação", 10, y + 6);
    y += 14;
    doc.text("────────────────────────", 8, y); y += 6;
    
    if (selectedAluno.foto) {
        try {
            doc.addImage(selectedAluno.foto, 'PNG', 52, 8, 24, 30);
        } catch (e) {
            console.error("Error adding image to PDF:", e);
        }
    }

    const addText = (text: string) => { doc.text(text, 8, y); y += 6; };

    addText(`Recibo nº: ${receiptId}`);
    addText(`Data: ${timestamp}`);
    addText(`Aluno: ${selectedAluno.nome}`);
    addText(`B.I.: ${selectedAluno.bi}`);
    addText(`Curso: ${selectedAluno.curso}`);
    addText(`Turno: ${selectedAluno.turno}`);
    addText(`Turma: ${selectedAluno.turma}`);
    addText(`Status: ${status}`);
    y += 2;
    mesesPagosArr.forEach(m => addText(m));
    y += 2;
    addText(`Responsável (Registo): ${selectedAluno.responsavel || '—'}`);
    y += 2;
    doc.text("────────────────────────", 8, y); y += 6;

    const qrValue = JSON.stringify({ receiptId, signature: signatureHex });
    const qr = new window.QRious({ value: qrValue, size: 120 });
    try {
        doc.addImage(qr.toDataURL(), 'PNG', 24, y, 32, 32);
    } catch (e) { console.error("Error adding QR code to PDF:", e); }
    y += 38;

    doc.setFontSize(7);
    doc.text("Assinatura digital (hash):", 8, y); y += 4;
    const sig = signatureHex || '';
    const chunk = 36;
    for (let i = 0; i < sig.length; i += chunk) {
        doc.text(sig.substring(i, i + chunk), 8, y);
        y += 4;
    }
    
    y += 4;
    const signatoryName = currentUser.name || 'FSOL Admin';

    // Signature line
    doc.setFont('Courier', 'normal');
    doc.setFontSize(9);
    doc.text("Assinatura: ____________________", 8, y);

    // Simulated handwriting for the signature
    doc.setFont('times', 'italic');
    doc.setFontSize(16);
    doc.setTextColor(30, 30, 120); // Dark blue ink color
    doc.text(signatoryName, 35, y - 1); // Positioned over the line
    
    // Reset font and color for subsequent text
    doc.setFont('Courier', 'normal');
    doc.setTextColor(0, 0, 0);

    y += 6;
    doc.setFontSize(8);
    doc.text("Obrigado pela sua confiança!", 8, y);


    const filename = `Recibo-${selectedAluno.id}-${receiptId}.pdf`;
    doc.save(filename);

    const newReceipt: LastReceipt = { receiptId, signatureHex, contentForSign, alunoId: selectedAluno.id, timestamp: new Date().toISOString() };
    setAppState(prev => ({ ...prev, lastReceipt: newReceipt }));
    showToast(`Recibo ${receiptId} gerado.`, 'success');

    if (selectedAluno.whatsapp) {
        const mensagem = encodeURIComponent(`Olá ${selectedAluno.nome}, o comprovativo (Recibo ${receiptId}) foi gerado. Por favor verifique o PDF.`);
        const waUrl = `https://wa.me/${selectedAluno.whatsapp.replace(/\D/g, '')}?text=${mensagem}`;
        window.open(waUrl, '_blank');
    }
  };

  const handleVerifyReceipt = async () => {
    if (!lastReceipt) {
        showToast('Nenhum recibo gerado nesta sessão.', 'error');
        return;
    }
    const recomputed = await hmacSha256Hex(SECRET_KEY, lastReceipt.contentForSign);
    if (recomputed === lastReceipt.signatureHex) {
        showToast(`OK — Assinatura válida (${lastReceipt.receiptId})`, 'success');
    } else {
        showToast(`INVÁLIDO — Assinatura não corresponde`, 'error');
    }
  };
  
  if (!currentUser.name) {
    return <LoginOverlay onLogin={handleLogin} onClearData={handleClearData} />;
  }

  return (
    <div className="min-h-screen bg-gray-100 text-gray-800">
      <header className="bg-accent text-white p-4 text-center text-2xl font-bold shadow-md relative">
        FSOL Ferrosol - Centro de Formação
        <div className="absolute top-2 right-4 text-sm font-normal">
          Responsável: <span className="font-semibold">{currentUser.name}</span>
        </div>
      </header>

      {selectedAluno?.foto && (
        <div className="bg-gray-200 py-4 flex justify-center">
            <img src={selectedAluno.foto} alt="Foto do aluno" className="w-28 h-36 object-cover border-4 border-white shadow-lg rounded-md" />
        </div>
      )}
      
      <main className="max-w-7xl mx-auto p-4 md:p-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <AddStudentForm onAddAluno={handleAddAluno} />
          
          <div className="space-y-8">
            <Card title="Consulta e Ações">
                <div className="mb-4">
                  <Input 
                    label="Pesquisar por nome (exato)" 
                    id="search" 
                    placeholder="Nome do aluno" 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  <div className="flex gap-4 mt-2">
                    <Button onClick={handleSearch}><SearchIcon className="w-5 h-5" /> Buscar</Button>
                    <Button onClick={() => setShowTurmaInfo(!showTurmaInfo)}><UsersIcon className="w-5 h-5"/>{showTurmaInfo ? 'Ocultar Turmas' : 'Consultar Turmas'}</Button>
                  </div>
                </div>

                {selectedAluno && <StudentInfo aluno={selectedAluno} />}

                <hr className="my-6"/>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                    <div>
                        <h3 className="text-lg font-semibold text-gray-800 mb-2">Registrar Pagamento</h3>
                        <Input label="Mês (1-3)" id="paymentMonth" type="number" min="1" max="3" placeholder="1" disabled={!selectedAluno} />
                    </div>
                    <Button 
                        onClick={() => handleRegisterPayment(parseInt((document.getElementById('paymentMonth') as HTMLInputElement).value))}
                        disabled={!selectedAluno}
                    >
                        Registrar
                    </Button>
                </div>

                <hr className="my-6"/>

                <div>
                    <h3 className="text-lg font-semibold text-gray-800 mb-2">Comprovativos</h3>
                    <p className="text-sm text-gray-600 mb-4">O recibo gerado será assinado digitalmente e terá um QR code para verificação.</p>
                    <div className="flex flex-col sm:flex-row gap-4">
                        <Button variant="primary" onClick={handleGenerateReceipt} disabled={!selectedAluno}><ReceiptIcon className="w-5 h-5"/>Gerar Recibo</Button>
                        <Button onClick={handleVerifyReceipt} disabled={!lastReceipt}><CheckCircleIcon className="w-5 h-5"/>Verificar Último</Button>
                    </div>
                    {lastReceipt && <p className="text-sm text-gray-500 mt-4">Última geração: {lastReceipt.receiptId}</p>}
                </div>
            </Card>

            {showTurmaInfo && (
              <Card title="Consulta de Turmas">
                <Select
                  label="Filtrar por Curso"
                  id="courseFilter"
                  value={courseFilter}
                  onChange={(e) => setCourseFilter(e.target.value)}
                >
                  <option value="">Todos os Cursos</option>
                  {CURSO_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
                <ClassList alunos={filteredAlunos} />
              </Card>
            )}
          </div>
        </div>
      </main>

      <footer className="text-center text-xs text-gray-500 py-4">
        Protótipo local • Dados guardados no navegador
      </footer>

      {toast && (
        <div className={`fixed bottom-5 right-5 p-4 rounded-lg shadow-lg text-white ${toast.type === 'success' ? 'bg-green-500' : 'bg-red-500'}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

// --- SUB-COMPONENTS ---
// Defined outside App to prevent re-creation on every render.

const LoginOverlay: React.FC<{onLogin: (bi: string, name: string) => void; onClearData: () => void;}> = ({ onLogin, onClearData }) => {
    const [name, setName] = useState('');
    const [bi, setBi] = useState('');
    const [error, setError] = useState('');

    const handleLoginClick = () => {
        if (!name.trim() || !bi.trim()) {
            setError('Preencha o seu Nome e B.I.');
            return;
        }
        setError('');
        onLogin(bi.trim(), name.trim());
    };

    return (
        <div className="fixed inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center z-50 backdrop-blur-sm">
            <div className="bg-white p-8 rounded-lg shadow-2xl w-full max-w-md">
                <h2 className="text-2xl font-bold text-center text-gray-800 mb-2">Entrar — FSOL</h2>
                <p className="text-center text-gray-600 mb-6">Insira o seu Nome e B.I. para iniciar a sessão.</p>
                <Input label="Seu Nome Completo" id="loginName" value={name} onChange={e => setName(e.target.value)} placeholder="Primeiro e último nome" />
                <Input label="B.I. do Responsável" id="loginBi" value={bi} onChange={e => setBi(e.target.value)} placeholder="Número do Bilhete" />
                {error && <p className="text-red-600 text-sm mb-4">{error}</p>}
                <div className="flex gap-4 mt-2">
                    <Button variant="primary" onClick={handleLoginClick} className="flex-1">Abrir Sessão</Button>
                    <Button variant="danger" onClick={onClearData} className="flex-1">Limpar Dados</Button>
                </div>
            </div>
        </div>
    );
};

const AddStudentForm: React.FC<{onAddAluno: (formData: any, fotoFile?: File) => void;}> = ({ onAddAluno }) => {
    const [formData, setFormData] = useState({
        nome: '', bi: '', curso: CURSO_OPTIONS[0], local: '', inscricaoData: '', turno: TURNO_OPTIONS[0] as Turno, whatsapp: ''
    });
    const [fotoFile, setFotoFile] = useState<File | undefined>();

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };
    
    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            setFotoFile(e.target.files[0]);
        }
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onAddAluno(formData, fotoFile);
        // Reset form
        setFormData({ nome: '', bi: '', curso: CURSO_OPTIONS[0], local: '', inscricaoData: '', turno: TURNO_OPTIONS[0], whatsapp: '' });
        setFotoFile(undefined);
        (document.getElementById('foto') as HTMLInputElement).value = '';
    };

    return (
        <Card title="Cadastro de Aluno">
            <form onSubmit={handleSubmit}>
                <Input label="Nome Completo" id="nome" name="nome" value={formData.nome} onChange={handleChange} placeholder="Nome do aluno" required />
                <Input label="B.I. (Bilhete de Identidade)" id="bi" name="bi" value={formData.bi} onChange={handleChange} placeholder="Número do Bilhete" required />
                <Select label="Curso" id="curso" name="curso" value={formData.curso} onChange={handleChange}>
                    {CURSO_OPTIONS.map(c => <option key={c}>{c}</option>)}
                </Select>
                <Input label="Moradia / Bairro" id="local" name="local" value={formData.local} onChange={handleChange} placeholder="Ex: Cacuaco" />
                <Input label="Data de Inscrição" id="inscricaoData" name="inscricaoData" type="date" value={formData.inscricaoData} onChange={handleChange} required />
                <Select label="Turno" id="turno" name="turno" value={formData.turno} onChange={handleChange}>
                    {TURNO_OPTIONS.map(t => <option key={t}>{t}</option>)}
                </Select>
                <Input label="WhatsApp" id="whatsapp" name="whatsapp" value={formData.whatsapp} onChange={handleChange} placeholder="+244 912 345 678" />
                <Input label="Foto do Aluno" id="foto" name="foto" type="file" accept="image/*" onChange={handleFileChange} />
                <p className="text-sm text-gray-500 mt-4 -mb-2">O responsável pelo registo será o utilizador com sessão iniciada.</p>
                <Button type="submit" variant="primary" className="w-full mt-4">
                    <UserPlusIcon className="w-5 h-5"/>Adicionar Aluno
                </Button>
            </form>
        </Card>
    );
};

const StudentInfo: React.FC<{aluno: Aluno}> = ({ aluno }) => {
    const status = verificaPropina(aluno);
    return (
        <div className="mt-6 border-t pt-6">
            <div className="flex gap-6 items-start">
              {aluno.foto && <img src={aluno.foto} alt="Foto do aluno" className="w-24 h-30 object-cover rounded-md shadow-md border" />}
              <div>
                  <h3 className="text-xl font-bold text-gray-900">{aluno.nome}</h3>
                  <p className="text-sm text-gray-500">ID: {aluno.id} | B.I.: {aluno.bi}</p>
                  <p className={`mt-2 text-sm font-semibold ${status === 'Ativo' ? 'text-green-600' : 'text-red-600'}`}>
                      Status: {status}
                  </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <p><strong>Curso:</strong> {aluno.curso}</p>
                <p><strong>Inscrição:</strong> {new Date(aluno.inscricaoData).toLocaleDateString('pt-PT')}</p>
                <p><strong>Moradia:</strong> {aluno.local || 'N/A'}</p>
                <p><strong>Turno:</strong> {aluno.turno}</p>
                <p><strong>Turma:</strong> {aluno.turma}</p>
                <p><strong>WhatsApp:</strong> {aluno.whatsapp || 'N/A'}</p>
                <p className="col-span-2"><strong>Responsável (Registo):</strong> {aluno.responsavel} (B.I. {aluno.responsavelBI})</p>
            </div>
            <div className="mt-4">
                <p className="font-semibold mb-2">Pagamentos:</p>
                <ul className="space-y-1 text-sm list-disc list-inside">
                    {aluno.pagamentos.map((p, i) => (
                        <li key={i} className={p ? 'text-green-700' : 'text-yellow-700'}>
                            Mês {i + 1}: {p ? `Pago em ${new Date(p).toLocaleDateString('pt-PT')}` : 'Em dívida'}
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
};

const ClassList: React.FC<{alunos: Aluno[]}> = ({ alunos }) => {
    const turmas = alunos.reduce((acc, aluno) => {
        const key = `${aluno.turno}-T${aluno.turma}`;
        if (!acc[key]) {
            acc[key] = { turno: aluno.turno, turma: aluno.turma, alunos: [] };
        }
        acc[key].alunos.push(aluno);
        return acc;
    }, {} as Record<string, { turno: Turno, turma: number, alunos: Aluno[] }>);

    return (
        <>
            {Object.keys(turmas).length > 0 ? (
                <div className="space-y-4">
                    {Object.values(turmas)
                        .sort((a,b) => a.turma - b.turma)
                        .sort((a,b) => a.turno.localeCompare(b.turno))
                        .map(({ turno, turma, alunos: classAlunos }) => (
                        <div key={`${turno}-${turma}`}>
                            <h4 className="font-bold text-md text-accent-dark">Turma {turma} — Turno {turno} ({classAlunos.length} alunos)</h4>
                            <ul className="text-sm text-gray-700 mt-1 pl-2 border-l-2 border-accent">
                                {classAlunos.map(a => <li key={a.id} className="py-1">{a.id} - {a.nome}</li>)}
                            </ul>
                        </div>
                    ))}
                </div>
            ) : <p className="text-gray-500">Nenhum aluno encontrado para os filtros selecionados.</p>}
        </>
    );
};
