/* ===== Núcleo do importador SIMIL -> fichas contingenciais (Danthi) =====
   Entrada: textos dos arquivos da pasta da OS, por caminho relativo.
   Saída: { ficha, arquivoFicha, state, fotos:[{nome,legenda}], pendencias:[...], resumo:{...} } */
(function (root) {
  'use strict';

  const FICHAS = {
    isolada: { nome: 'Unidade Isolada', arquivo: 'Laudo_SIMIL_Unidade_Isolada_Construcao_Contingencia.html' },
    predio: { nome: 'Unidade em Prédio', arquivo: 'Laudo_unidade_predio_Contingencia.html' },
    lai: { nome: 'Laudo de Análise (LAI)', arquivo: 'LAI_ConstrIndiv_contigencia.html' }
  };

  const ISOLADAS = /casa|sobrado|village|galp|terreno|lote|chal|kitnet isolad|pr[eé]dio inteiro/i;
  const EM_PREDIO = /apart|sala|loja|vaga|flat|kitnet|studio|cobertura|conjunto/i;

  // ---------- utilidades ----------
  const s = v => (v === undefined || v === null) ? '' : String(v).trim();
  const int = v => { const n = parseInt(String(v ?? '').replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : 0; };
  const numBR = v => { if (v === undefined || v === null || v === '') return NaN; if (typeof v === 'number') return v; return Number(String(v).replace(/\./g, '').replace(',', '.')); };
  const r2 = n => Math.round(n * 100) / 100;
  const dataBR = v => { const m = s(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : s(v); };
  const fmtBR = (n, d = 2) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const titulo = t => s(t).toLowerCase().replace(/(^|[\s\/(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos|E)\b/g, w => w.toLowerCase());

  function acharArquivo(arqs, re) { return Object.keys(arqs).find(p => re.test(p)); }
  function lerJson(arqs, re) { const p = acharArquivo(arqs, re); if (!p) return null; try { return JSON.parse(arqs[p]); } catch (e) { return null; } }

  // ---------- convocação / conferência ----------
  function lerConferencia(md) {
    const c = {};
    if (!md) return c;
    md = md.replace(/\r/g, '');
    const sec = md.split(/\n## /);
    const conv = sec.find(x => /^Convoca/.test(x)) || '';
    conv.split('\n').forEach(l => { const m = l.match(/^- ([^:]+):\s*(.*)$/); if (m) c[m[1].trim()] = m[2].trim(); });
    const al = sec.find(x => /^Alertas/.test(x));
    c._alertas = al ? al.split('\n').filter(l => /^- /.test(l)).map(l => l.slice(2).trim()) : [];
    const insc = md.match(/\| inscricao_municipal \| ([^|]+) \|/);
    c._inscricao = insc ? insc[1].trim() : '';
    const cnm = md.match(/\| (?:cnm|codigo_nacional_matricula) \| ([^|]+) \|/i);
    c._cnm = cnm ? cnm[1].trim() : '';
    const lg = md.match(/\| endereco_logradouro \| ([^|]+) \|/);
    c._logradouro = lg ? lg[1].trim() : '';
    const nu = md.match(/\| endereco_numero \| ([^|]+) \|/);
    c._numero = nu ? nu[1].trim() : '';
    const compl = md.match(/\| complemento_unidade \| ([^|]+) \|/);
    c._complemento = compl ? compl[1].trim() : '';
    const bloco = md.match(/\| bloco \| ([^|]+) \|/);
    c._bloco = bloco ? bloco[1].trim() : '';
    const fr = md.match(/\| fracao_ideal \| ([^|]+) \|/);
    c._fracao = fr ? fr[1].trim() : '';
    const docs = [...md.matchAll(/\n## ([^\n]+?\.pdf) — ([^\n]+)/gi)].map(m => m[1]);
    c._docs = docs;
    return c;
  }
  function lerConvocacao(txt) {
    const c = {};
    if (!txt) return c;
    const dem = txt.match(/Demandante:\s*([^\r\n]+)/); if (dem) c.demandante = dem[1].trim();
    const at = txt.match(/Atividade:\s*([A-Z]\d{3})\s*-?\s*([^\r\n]*)/); if (at) { c.atividade = at[1]; c.atividadeDesc = at[2].trim(); }
    const pr = txt.match(/Produto\s*\.*:\s*(\d+)\s*-?\s*([^\r\n]*)/); if (pr) { c.produto = pr[1]; c.produtoDesc = pr[2].trim(); }
    return c;
  }

  // ---------- relatório estatístico (RTF do SisDEA) ----------
  function rtfParaTexto(rtf) {
    let t = rtf.replace(/\{\\\*?\\(?:pict|shppict|nonshppict|blipuid)(?:[^{}]|\{[^{}]*\})*\}/g, '');
    t = t.replace(/\\'([0-9a-f]{2})/gi, (m, h) => { const b = parseInt(h, 16); return CP1252[b] || String.fromCharCode(b); });
    t = t.replace(/\\cell\b/g, ' | ').replace(/\\(row|par|line)\b/g, '\n');
    t = t.replace(/\\[a-zA-Z]+-?\d* ?/g, '').replace(/[{}]/g, '').replace(/\\\*/g, '').replace(/[0-9a-f]{80,}/gi, '');
    return t.replace(/·\./g, '').replace(/[ \t]+/g, ' ');
  }
  const CP1252 = (() => { const m = {}; for (let i = 160; i < 256; i++) m[i] = String.fromCharCode(i); Object.assign(m, { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ', 159: 'Ÿ' }); return m; })();

  function lerGraus(texto) {
    const out = { pontos: null, fundamentacao: '', precisao: '' };
    if (!texto) return out;
    const i = texto.indexOf('TABELA DE FUNDAMENTA');
    if (i >= 0) {
      const seg = texto.slice(i, i + 6000);
      const fim = seg.search(/GR[ÁA]FICOS|\n\s*1[5-9]\)/);
      const tab = fim > 0 ? seg.slice(0, fim) : seg;
      const cel = tab.split('|').map(x => x.replace(/\\/g, '').trim());
      // cada item: nº, descrição, III, II, I, pontos  -> pega o número que vem antes do próximo nº de item
      const pts = [];
      for (let item = 1; item <= 6; item++) {
        const k = cel.findIndex((c, j) => c === String(item) && j + 5 < cel.length && /[a-zA-Z]/.test(cel[j + 1]));
        if (k >= 0 && /^[123]$/.test(cel[k + 5])) pts.push(+cel[k + 5]);
      }
      if (pts.length === 6) { out.pontos = pts; out.fundamentacao = grauFundamentacao(pts); }
    }
    const j = texto.indexOf('Grau de Precis');
    if (j >= 0) {
      const seg = texto.slice(j, j + 600);
      const m = seg.match(/Valor M[ée]dio[^\n]*?\|\s*(I{1,3})\s*\|/) || seg.match(/\|\s*(I{1,3})\s*\|/);
      if (m) out.precisao = 'Grau ' + m[1];
    }
    return out;
  }
  function lerEquacao(texto) {
    if (!texto) return '';
    const i = texto.search(/EQUA[ÇC][ÃA]O DE REGRESS[ÃA]O\s*:/i);
    if (i < 0) return '';
    const resto = texto.slice(i).replace(/^[^:]*:/, '');
    const fim = resto.search(/FUN[ÇC][ÃA]O ESTIMATIVA|\n\s*\d{1,2}\)\s/i);
    return (fim > 0 ? resto.slice(0, fim) : resto.slice(0, 1500)).replace(/[·•|]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  // NBR 14653-2: III = 3 pts, II = 2, I = 1. Itens obrigatórios 2, 4, 5 e 6.
  function grauFundamentacao(p) {
    const soma = p.reduce((a, b) => a + b, 0);
    const obrig = [p[1], p[3], p[4], p[5]], demais = [p[0], p[2]];
    if (soma >= 16 && obrig.every(x => x >= 3) && demais.every(x => x >= 2)) return 'Grau III';
    if (soma >= 10 && obrig.every(x => x >= 2) && demais.every(x => x >= 1)) return 'Grau II';
    if (soma >= 6 && p.every(x => x >= 1)) return 'Grau I';
    return 'Fora de enquadramento';
  }

  // ---------- valor por extenso ----------
  function extenso(valor) {
    const U = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
    const D = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
    const C = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
    const ate999 = n => { if (n === 0) return ''; if (n === 100) return 'cem'; const c = Math.floor(n / 100), r = n % 100; const p = []; if (c) p.push(C[c]); if (r) { if (r < 20) p.push(U[r]); else { const d = Math.floor(r / 10), u = r % 10; p.push(u ? D[d] + ' e ' + U[u] : D[d]); } } return p.join(' e '); };
    const inteiro = Math.floor(valor), cent = Math.round((valor - inteiro) * 100);
    const grupos = [[1e9, 'bilhão', 'bilhões'], [1e6, 'milhão', 'milhões'], [1e3, 'mil', 'mil']];
    let n = inteiro; const partes = [];
    for (const [b, sg, pl] of grupos) { const q = Math.floor(n / b); if (q) { partes.push(b === 1e3 && q === 1 ? 'mil' : ate999(q) + ' ' + (q === 1 ? sg : pl)); n %= b; } }
    if (n) partes.push(ate999(n));
    let txt = '';
    if (partes.length) { const ult = partes.pop(); txt = partes.length ? partes.join(', ') + ((n && (n < 100 || n % 100 === 0)) ? ' e ' : ', ') + ult : ult; if (/(milhão|milhões|bilhão|bilhões)$/.test(txt)) txt += ' de'; txt += inteiro === 1 ? ' real' : ' reais'; }
    if (cent) txt += (txt ? ' e ' : '') + ate999(cent) + (cent === 1 ? ' centavo' : ' centavos');
    return txt ? txt.charAt(0).toUpperCase() + txt.slice(1) : 'Zero reais';
  }

  // ---------- conversões de vocabulário ----------
  function faixaIdade(v) {
    const n = numBR(v); if (!Number.isFinite(n)) return '';
    if (n <= 5) return '≤ 5'; if (n <= 10) return '> 5 ≤ 10'; if (n <= 20) return '> 10 ≤ 20'; if (n <= 50) return '> 20 ≤ 50'; if (n <= 100) return '> 50 ≤ 100'; return '> 100';
  }
  const EQUIP_FORM = ['Aquecimento Solar', 'Armários Embutidos', 'Ar Condicionado', 'Campos de Futebol/Golfe', 'Equipamentos de Segurança', 'Espaço com Churrasqueira', 'Espaço c/ Churrasqueira Privativo', 'Estacionamento para visitantes', 'Gerador', 'Lareira', 'Rede Interna de Gás', 'Mini-Quadra Esportiva', 'Piscina', 'Piscina Privativa', 'Play Ground', 'Poço Artesiano', 'Portaria e/ou Guarita', 'Salão de Festas', 'Outros Salões de Lazer', 'Sauna / Ofurô / Hidromassagem', 'Sauna / Ofurô / Hidromassagem Privativa', 'Quadra de Tênis', 'Quadra Poliesportiva', 'Central Aquecimento de Água', 'Pilotis', 'Outros Equipamentos', 'Não Possui Equipamentos'];
  const norm = t => s(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function equipParaFicha(lista, alvo) {
    if (!Array.isArray(lista) || !lista.length) return [alvo.find(x => /n[aã]o possui/i.test(x))];
    const idx = Object.fromEntries(alvo.map(x => [norm(x).replace(/s$/, ''), x]));
    return lista.map(e => { const k = norm(e).replace(/s$/, ''); return idx[k] || alvo.find(x => norm(x).replace(/s/g, '') === norm(e).replace(/s/g, '')) || e; });
  }
  const COMODOS_UNID = [['quartos', 'Quarto(s)'], ['salas', 'Sala(s)'], ['cozinhas', 'Cozinha(s)'], ['banheirosSuite', 'Banheiro(s) Privativo(s)'], ['banheirosSociais', 'Banheiro(s) Social(ais)'], ['lavabos', 'Lavabo(s)'], ['areasServico', 'Área(s) de Serviço'], ['varandas', 'Sacada(s)/Varanda(s)']];
  const COMODOS_LAI = [['quartos', 'dvQuarto'], ['salas', 'dvSala'], ['cozinhas', 'dvCozinha'], ['banheirosSuite', 'dvBanhPriv'], ['banheirosSociais', 'dvBanhSocial'], ['lavabos', 'dvLavabo'], ['areasServico', 'dvAreaServ'], ['varandas', 'dvSacada']];

  // Região: o SIMIL original era preenchido pelo agente "pelo conhecimento da região".
  // Aqui vai uma sugestão padrão de área urbana consolidada, sempre marcada para conferência.
  function sugestaoRegiao(V) {
    const resid = /resid/i.test(s(V.dados.uso) + s(V.dados.terrenoVocacao) + s(V.dados.predioDestinacao)) || /casa|apart/i.test(V.tipologia);
    const multi = /apart/i.test(V.tipologia) || /multi/i.test(s(V.dados.terrenoVocacao));
    return {
      infra: ['Água Potável', 'Esgoto Sanitário', 'Energia Elétrica', 'Telefone', 'Pavimentação', 'Esgoto Pluvial', 'Iluminação Pública'],
      servicos: ['Coleta de Lixo', 'Transporte Coletivo', 'Comércio', 'Rede Bancária', 'Educação', 'Saúde', 'Segurança'],
      usos: resid ? (multi ? ['Residencial Multifamiliar', 'Residencial Unifamiliar', 'Comercial'] : ['Residencial Unifamiliar', 'Comercial']) : ['Comercial'],
      padrao: s(V.dados.padraoAcabamento || V.dados.predioPadrao) || 'Normal (forte predominância)',
      via: 'Local', contexto: 'Região não Central', influVal: 'Sem Destaque', influDes: 'Sem Destaque'
    };
  }

  function equacaoTexto(M) {
    if (!M || !M.modelo_info) return '';
    const mi = M.modelo_info;
    const reg = (mi.regressores || []).map(([n, f]) => `${n} (${f})`).join('; ');
    const dep = mi.dependente ? `Variável dependente: valor unitário (${mi.dependente}).` : '';
    return `Modelo de regressão linear múltipla (SisDEA, ${s(M.modelo)}): ${mi.n} dados de mercado, ${mi.k} variáveis independentes. ${dep} Variáveis: ${reg}. ${s(M.estimador)}.`.replace(/\s+/g, ' ').trim();
  }

  // ---------- montagem ----------
  function montarProjeto(arqs, cfg) {
    cfg = cfg || {};
    const pend = [];
    const V = lerJson(arqs, /(^|\/)simil_vistoria\.json$/);
    if (!V || !V.dados) throw new Error('Não encontrei o simil_vistoria.json nesta pasta. Preencha a vistoria no dashboard primeiro.');
    const D = lerJson(arqs, /(^|\/)simil_decisao\.json$/);
    const M = lerJson(arqs, /04 - Produtos\/valores_motor\.json$/) || lerJson(arqs, /(^|\/)valores_motor\.json$/);
    const ST = lerJson(arqs, /(^|\/)simil_status\.json$/);
    const conf = lerConferencia(arqs[acharArquivo(arqs, /(^|\/)simil_conferencia\.md$/)] || '');
    const convTxt = arqs[acharArquivo(arqs, /01 - Convoca[^/]*\/[^/]+\.txt$/)] || '';
    const conv = lerConvocacao(convTxt);
    const relP = acharArquivo(arqs, /04 - Produtos\/Relat[^/]*\.rtf$/);
    const relTxt = relP ? rtfParaTexto(arqs[relP]) : '';
    const graus = lerGraus(relTxt);
    const equacao = lerEquacao(relTxt);
    if (!equacao) pend.push('Não achei a equação de regressão no relatório estatístico (item 9).');
    const d = V.dados;

    const atividade = s(conf['Atividade'] || conv.atividade || cfg.atividade).toUpperCase();
    let ficha;
    if (/^B43[78]$/.test(atividade)) ficha = 'lai';
    else if (EM_PREDIO.test(s(V.tipologia)) && !/casa/i.test(s(V.tipologia))) ficha = 'predio';
    else if (ISOLADAS.test(s(V.tipologia))) ficha = 'isolada';
    else { ficha = 'isolada'; pend.push(`Tipologia "${s(V.tipologia)}" não reconhecida: usei a ficha de Unidade Isolada.`); }

    // valores
    const area = M && M.area ? numBR(M.area.valor) : NaN;
    let valor = D ? numBR(D.valor) : NaN, vmin = D ? numBR(D.minimo) : NaN, vmax = D ? numBR(D.maximo) : NaN;
    if (!Number.isFinite(valor)) {
      pend.push('Sem simil_decisao.json (valor da Central): usei o valor médio do motor. Confira antes de emitir.');
      if (M && M.total) { valor = Math.round(M.total.med); vmin = Math.round(M.total.min); vmax = Math.round(M.total.max); }
    }
    if (!M) pend.push('Sem valores_motor.json: área de referência e equação ficaram em branco.');
    const unit = Number.isFinite(valor) && area > 0 ? Math.round(valor / area * 1e6) / 1e6 : '';
    if (!graus.precisao) pend.push('Não achei o Grau de Precisão no relatório estatístico (RTF da pasta 04).');
    if (!graus.fundamentacao) pend.push('Não achei a Tabela de Fundamentação no relatório estatístico (RTF da pasta 04).');

    const municipio = titulo(conf['Município'] || (s(conf['Cidade/UF']).split('/')[0]));
    const uf = s(conf['Cidade/UF']).split('/')[1] || '';
    const bairro = titulo(conf['Bairro']);
    const endBase = conf._logradouro ? titulo(conf._logradouro) + (conf._numero ? ', ' + conf._numero : '') : titulo(conf['Endereço']);
    const compl = [conf._complemento, conf._bloco].filter(Boolean).join(' ');
    const endereco = [endBase, compl].filter(Boolean).join(' - ');
    const mat = s(conf['Matrícula RGI']);
    const matNum = (mat.match(/^(\d+)/) || [])[1] || '';
    const matOf = (mat.match(/Of[íi]cio:\s*(\d+)/) || [])[1] || '';
    const matCart = (mat.match(/Cart[óo]rio:\s*(\d+)/) || [])[1] || '';
    const hoje = new Date(); const hojeISO = new Date(hoje.getTime() - hoje.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const reg = sugestaoRegiao(V);
    pend.push('Região (infraestrutura, serviços, usos, padrão, via, contexto e influências): sugestão padrão de área urbana. Ajuste ao que o SIMIL marcaria para esta região.');

    const infoComp = [];
    (conf._alertas || []).forEach(a => infoComp.push(a));
    if (ST && Array.isArray(ST.pontos)) ST.pontos.filter(p => /[ÔO]nus/i.test(p)).forEach(p => infoComp.push(p));
    if (infoComp.length) pend.push('Informações complementares: trouxe os alertas e divergências da conferência. Reescreva como deve sair no laudo.');

    const docs = (conf._docs && conf._docs.length ? conf._docs : Object.keys(arqs).filter(p => /02 - Documentos\/[^/]+\.pdf$/i.test(p)).map(p => p.split('/').pop()));
    const sig = Object.assign({}, cfg.signatarios || {});
    if (!s(sig.empresa) && conf['Empresa']) sig.empresa = conf['Empresa'];
    if (!s(sig.cnpj) && conf['CNPJ']) sig.cnpj = conf['CNPJ'];
    if (!s(sig.rt) && conf['A/C']) sig.rt = titulo(conf['A/C']);
    const NOMES_SIG = { rt: 'responsável técnico', formacao: 'formação', crea: 'CREA/CAU', cpfMat: 'CPF do RT', empresa: 'empresa', cnpj: 'CNPJ', repLegal: 'representante legal', cpfRep: 'CPF do representante' };
    const faltaSig = Object.keys(NOMES_SIG).filter(k => !s(sig[k])).map(k => NOMES_SIG[k]);
    if (faltaSig.length) pend.push('Signatários: falta ' + faltaSig.join(', ') + '. Preencha uma vez em "Dados dos signatários" no dashboard (ou no quadro 1 do importador).');

    const adjud = /adjudic|consolida/i.test(s(cfg.tipoVistoriaOS) + ' ' + s(conf['Produto']) + ' ' + s(conv.produtoDesc) + ' ' + s(conf['Descrição']) + ' ' + s(ST && ST.tipo_vistoria));
    pend.push('Finalidade, interessado, situação e pressupostos: usei a regra de ' + (adjud ? 'imóvel adjudicado (conforme documentação)' : 'vistoria interna (conforme retratado em vistoria)') + '. Confira.');
    const semReq = V.requisito_nao_atendido === false || V.requisito_nao_atendido === undefined || V.requisito_nao_atendido === null;
    const comuns = {
      modeloNo: s(V.os), versao: '1', sigilo: '#INTERNO.CAIXA',
      unidadeDemandante: s(conv.demandante),
      uf, municipio, bairro, endereco, cep: s(conf['CEP']), cadMunicipal: conf._inscricao,
      finalidade: adjud ? 'Adjudicado' : 'Garantia',
      objetivo: 'Valor de Compra e Venda', interessado: adjud ? 'Unidade CAIXA' : 'Cliente Agência ou de CCA',
      pressupostos: adjud
        ? 'Imóvel adjudicado: considerado tal como descrito na documentação disponibilizada e caracterizado pelos imóveis assemelhados da região.'
        : 'Imóvel considerado conforme retratado na vistoria realizada em ' + dataBR(d.dataVistoria) + '.',
      infraUrbana: reg.infra.join(', '), servicos: reg.servicos.join(', '), usosLogradouro: reg.usos.join(', '),
      padraoRegiao: reg.padrao, viaAcesso: reg.via, contextoUrbano: 'Região Não Central', influVal: reg.influVal, influDes: reg.influDes,
      vistoria: s(d.tipoVistoria), dataVistoria: s(d.dataVistoria), ocupacao: s(d.ocupacao),
      orientacao: s(d.orientacao), vista: s(d.vista),
      pisosSecos: s(d.pisoSecas), pisosMolhados: s(d.pisosMolhadas), paredesMolhadas: s(d.paredesMolhadas),
      padraoUnidade: s(d.padraoAcabamento), conservacaoUnidade: s(d.estadoConservacao),
      vicios: s(d.patViciosGraves), danos: s(d.patOutros), estabilidade: s(d.patEstabilidade), habitabilidade: s(d.patHabitabilidade),
      conformidade: s(d.imovelReal),
      garantia: semReq ? 'Sim, Somos Favoráveis à Aceitação do Imóvel Como Garantia' : '',
      _requirements: { gerais: [], fgts: [], compra: [] },
      performance: s(d.performancePercebida), ofertas: s(d.nivelOferta), liquidez: s(d.liquidezInferida), metodo: s(d.metodoEspecificacao),
      fundamentacao: graus.fundamentacao, precisao: graus.precisao,
      situacao: adjud ? 'Situação Paradígma: Imóvel considerado como os imóveis assemelhados e/ou tal como descrito na documentação' : 'Imóvel Considerado na Sua Real Condição',
      tipoValor: 'Valor de Compra e Venda', dataRef: s(d.dataVistoria),
      areaRef: Number.isFinite(area) ? String(area) : '', valorUnit: unit === '' ? '' : String(unit),
      valorAvaliacao: Number.isFinite(valor) ? String(valor) : '', valorExtenso: Number.isFinite(valor) ? extenso(valor) : '',
      valorMin: Number.isFinite(vmin) ? String(vmin) : '', valorMax: Number.isFinite(vmax) ? String(vmax) : '',
      equacao: equacao,
      matNumero: matNum, matOficio: matOf ? matOf + 'º Ofício' : '', matCartorio: matCart ? 'CNS ' + matCart : '', matUF: uf, matCNM: conf._cnm,
      documentos: docs.join('\n'), informacoes: [equacaoTexto(M)].concat(infoComp).filter(Boolean).join('\n'),
      rt: s(sig.rt), formacao: s(sig.formacao), crea: s(sig.crea), cpfMat: s(sig.cpfMat), empresa: s(sig.empresa), cnpj: s(sig.cnpj), repLegal: s(sig.repLegal), cpfRep: s(sig.cpfRep),
      local: municipio && uf ? municipio + '/' + uf : municipio, dataEmissao: hojeISO
    };
    if (!semReq) pend.push('A vistoria marcou requisito não atendido: selecione os requisitos e a justificativa na ficha.');
    if (!comuns.cadMunicipal) pend.push('Cadastro municipal não encontrado nos documentos.');
    pend.push('Latitude/longitude: preencher na ficha.');

    let st;
    if (ficha === 'isolada') {
      st = Object.assign({}, comuns, {
        categoria: /casa|sobrado/i.test(V.tipologia) ? 'Casa' : titulo(V.tipologia),
        uso: /resid/i.test(d.uso) ? 'Residencial' : s(d.uso),
        ed_insercao: s(d.insercao), ed_uso: s(d.uso), ed_teto: s(d.teto), ed_cobertura: s(d.cobertura), ed_paredes: s(d.paredesExternas),
        fachada: s(d.fachadaPrincipal), demaisFachadas: s(d.fachadaDemais), esquadrias: s(d.esquadriasPrincipal), demaisEsquadrias: s(d.esquadriasDemais),
        ed_idade: faixaIdade(d.idadeAparente),
        ed_subsolos: s(d.pavSubsolo), ed_terreos: s(d.pavTerreo), ed_mezaninos: s(d.pavMezanino), ed_sobrelojas: s(d.pavSobreloja), ed_outros_pav: s(d.pavSuperiores), ed_coberturas: s(d.pavCobertura),
        ed_localizacao: s(d.implantacao), ed_vista: s(d.vista), ed_orientacao: s(d.orientacao),
        vagasCob: s(d.vagasCobertas), vagasDesc: s(d.vagasDescobertas),
        avPriv: Number.isFinite(area) ? String(area) : '', avDesc: '0', avCom: '0', navPriv: '0', navDesc: '0', navCom: '0',
        ter_unidade_area: String(numBR(d.terrenoArea) || ''), ter_unidade_testada: String(numBR(d.terrenoTestada) || ''),
        ter_unidade_posicao: s(d.terrenoPosicao), ter_unidade_greide: s(d.terrenoCota), ter_unidade_formato: s(d.terrenoFormato), ter_unidade_inclinacao: s(d.terrenoInclinacao),
        ter_unidade_cercamento: s(d.terrenoCercamento), ter_unidade_frente: s(d.terrenoCercFrente), ter_unidade_laterais: s(d.terrenoCercLateral), ter_unidade_vocacao: s(d.terrenoVocacao),
        areaTerreno: String(numBR(d.terrenoArea) || ''), testada: String(numBR(d.terrenoTestada) || ''), posicaoTerreno: s(d.terrenoPosicao), cota: s(d.terrenoCota),
        cercamento: s(d.terrenoCercamento), cercaFrente: s(d.terrenoCercFrente), cercaLF: s(d.terrenoCercLateral)
      });
      pend.push('Lados do terreno: preencher na ficha.');
    } else if (ficha === 'predio') {
      st = Object.assign({}, comuns, {
        categoria: /sala/i.test(V.tipologia) ? 'Sala comercial' : /loja/i.test(V.tipologia) ? 'Loja em prédio' : /vaga/i.test(V.tipologia) ? 'Vaga de garagem autônoma' : 'Apartamento',
        uso: s(d.uso), posicaoFisica: s(d.posicaoFisica), andar: s(d.andar), qtdAndar: s(d.unidadesAndar),
        pavUnidade: s(d.pavimentosUnidade), cobertura: s(d.cobertura), paredes: s(d.paredesInternas),
        fracao: conf._fracao && conf._fracao !== '1,000' ? conf._fracao : '',
        avPriv: Number.isFinite(area) ? String(area) : '', avDesc: '0', avCom: '0', navPriv: '0', navDesc: '0', navCom: '0',
        vcLivre: s(d.vagasCobertasLivres || '0'), vcBloq: '0', vdLivre: s(d.vagasDescobertasLivres || '0'), vdBloq: '0',
        implantacao: s(d.insercao), destinacao: s(d.predioDestinacao), pavPredio: s(d.predioPavimentos), subsolos: s(d.predioSubsolos), elevadores: s(d.predioElevadores),
        unidadesPredio: s(d.predioUnidades), conservacaoPredio: s(d.predioConservacao), idade: faixaIdade(d.idadeAparente).replace(/≤/g, '<='),
        fachada: s(d.fachadaPrincipal), demaisFachadas: s(d.fachadaDemais), esquadrias: s(d.esquadriasPrincipal), demaisEsquadrias: s(d.esquadriasDemais),
        padraoPredio: s(d.predioPadrao), cercamento: s(d.empCercamento), controle: s(d.empControleAcesso)
      });
      pend.push('Prédio/empreendimento: taxa de condomínio, ocupação do térreo, circulação, cobertura do prédio, nº de prédios, total de unidades e terreno do empreendimento são manuais.');
      if (!st.fracao) pend.push('Fração ideal não encontrada nos documentos.');
    } else {
      st = montarLai(V, d, comuns, reg, atividade, area, valor, graus, pend, conf);
    }

    // divisão interna e equipamentos (fichas de unidade)
    if (ficha !== 'lai') {
      const q = {}; COMODOS_UNID.forEach(([k, n]) => { const v = int(d[k]); if (v > 0) q[n] = String(v); });
      st._divisaoInterna = { quantidades: q, outros: '' };
      st.divisao = COMODOS_UNID.filter(([k]) => int(d[k]) > 0).map(([k, n]) => int(d[k]) + ' ' + n).join(', ');
      st._equipamentos = equipParaFicha(V.equipamentos, EQUIP_FORM);
      st.equipamentos = EQUIP_FORM.filter(x => st._equipamentos.includes(x)).join(', ');
      st._infraUrbana = reg.infra.slice(); st._servicosPublicos = reg.servicos.slice(); st._usosLogradouro = reg.usos.slice();
    }

    const fotos = (V.fotos || []).slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).map(f => ({ nome: f.nome, legenda: [f.legenda, f.descricao].filter(Boolean).join(' ') }));
    if (!fotos.length) pend.push('A vistoria não tem fotos selecionadas.');

    return {
      ficha, fichaNome: FICHAS[ficha].nome, arquivoFicha: FICHAS[ficha].arquivo, state: st, fotos, pendencias: pend,
      resumo: { os: s(V.os), tipologia: s(V.tipologia), atividade, valor, vmin, vmax, area, unit, graus, pontos: graus.pontos }
    };
  }

  function montarLai(V, d, comuns, reg, atividade, area, valor, graus, pend, conf) {
    const endBase = conf._logradouro ? conf._logradouro + (conf._numero ? ', ' + conf._numero : '') : s(conf['Endereço']);
    const mNum = endBase.match(/,\s*(\S+)\s*$/);
    const st = {
      sigilo: '#INTERNO.CAIXA', versao: '1', modelo: 'Simplificado de uso restrito', objetivo: 'Análise de Viabilidade Técnica',
      pressupostos: 'Terreno considerado vazio e imóvel proposto considerado pronto',
      finalidade: atividade === 'B438' ? 'Aquisição de terreno e construção' : 'Construção em terreno próprio',
      numAS: comuns.modeloNo, proponente: comuns.interessado, destinacao: 'Residencial', categoria: /casa|sobrado/i.test(V.tipologia) ? 'Casa' : 'Outros Vide Inform. Complem',
      cep: comuns.cep, uf: comuns.uf, municipio: comuns.municipio, bairro: comuns.bairro,
      logradouro: titulo(endBase.replace(/,\s*\S+\s*$/, '')), numero: mNum ? mNum[1] : '', datum: 'SIRGAS 2000',
      tipoVistoria: s(d.tipoVistoria), dataVistoria: s(d.dataVistoria),
      usosLogradouro: reg.usos.map(u => u), infraUrbana: reg.infra.slice(), servicos: reg.servicos.slice(),
      padraoRegiao: reg.padrao, influVal: reg.influVal, influDes: reg.influDes, viaAcesso: reg.via, contextoUrbano: reg.contexto,
      padraoAcab: s(d.padraoAcabamento), paredes: s(d.paredesExternas || d.paredesInternas),
      pisosSecos: s(d.pisoSecas), pisosMolhados: s(d.pisosMolhadas), paredesMolhadas: s(d.paredesMolhadas),
      orientacao: s(d.orientacao), vista: s(d.vista), implantacao: s(d.insercao),
      vagasCob: s(d.vagasCobertas || '0'), vagasDesc: s(d.vagasDescobertas || '0'),
      nSubsolos: s(d.pavSubsolo || '0'), nTerreos: s(d.pavTerreo || '0'), nMezaninos: s(d.pavMezanino || '0'), nSobrelojas: s(d.pavSobreloja || '0'), nPavOutros: s(d.pavSuperiores || '0'), nCoberturas: s(d.pavCobertura || '0'),
      esqPrincipal: s(d.esquadriasPrincipal), demaisEsq: s(d.esquadriasDemais), fachada: s(d.fachadaPrincipal), demaisFachadas: s(d.fachadaDemais),
      teto: s(d.teto), cobertura: s(d.cobertura),
      equipamentos: equipParaFicha(V.equipamentos, ['Aquecimento Solar', 'Armários Embutidos', 'Ar Condicionado', 'Campo de Futebol/Golfe', 'Equipamento de Segurança', 'Espaço com Churrasqueira', 'Espaço c/ Churrasqueira Privativo', 'Gerador', 'Lareira', 'Rede Interna de Gás', 'Mini-Quadra Esportiva', 'Piscina', 'Piscina Privativa', 'Playground', 'Poço Artesiano', 'Portaria e/ou Guarita', 'Salão de Festas', 'Outros Salões de Lazer', 'Sauna / Ofurô / Hidromassagem', 'Sauna / Ofurô / Hidromassagem Privativa', 'Quadra de Tênis', 'Quadra Poliesportiva', 'Central Aquecimento de Água', 'Pilotis', 'Outros, Vide Inform. Compl.', 'Não Possui Equipamentos']),
      tPosicao: s(d.terrenoPosicao), tCota: s(d.terrenoCota), tFormato: s(d.terrenoFormato), tInclinacao: s(d.terrenoInclinacao),
      tCerc: s(d.terrenoCercamento), tCercF: s(d.terrenoCercFrente), tCercLF: s(d.terrenoCercLateral), tVocacao: s(d.terrenoVocacao),
      tArea: String(numBR(d.terrenoArea) || ''), tTestada: String(numBR(d.terrenoTestada) || ''),
      situacao: 'Imóvel avaliado considerado pronto, conforme projeto e especificações apresentados.',
      tipoValor: 'Valor de mercado do imóvel considerado pronto', dataRef: s(d.dataVistoria),
      avGlobal: Number.isFinite(valor) ? String(valor) : '', eqPronto: comuns.equacao,
      reqMin: comuns.garantia ? 'Sim, Atendeu' : '',
      garantia: comuns.garantia ? 'Sim, Somos Favoráveis à Aceitação do Imóvel Como Garantia' : '',
      informacoes: comuns.informacoes, relacao: comuns.documentos,
      rt: comuns.rt, formacao: comuns.formacao, crea: comuns.crea, cpfMat: comuns.cpfMat, empresa: comuns.empresa, cnpj: comuns.cnpj, repLegal: comuns.repLegal, cpfRep: comuns.cpfRep,
      dataEmissao: comuns.dataEmissao
    };
    COMODOS_LAI.forEach(([k, id]) => { st[id] = String(int(d[k])); });
    pend.push('LAI: Número da AS foi preenchido com o nº da OS. Confira o formato (termina em .01).');
    pend.push('LAI: sistema construtivo, regime de construção, Selo Casa Azul, obras pré-executadas, áreas a construir, orçamento, BDI, cronograma, alvará, ART e projetos são manuais (vêm dos documentos do proponente).');
    if (atividade === 'B438') pend.push('LAI B438: valor do terreno vem do segundo modelo do SisDEA. Preencha "Valor de Avaliação do Terreno" e "Compra e Venda do Terreno".');
    pend.push('LAI: ainda não testado com uma OS real B437/B438. Confira com atenção na primeira vez.');
    return st;
  }

  root.ImportadorSIMIL = { montarProjeto, rtfParaTexto, lerGraus, lerEquacao, grauFundamentacao, extenso, FICHAS };
})(typeof window !== 'undefined' ? window : globalThis);
