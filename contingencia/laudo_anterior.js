/* ===== Laudo anterior -> formulário de vistoria (adjudicadas) — Danthi =====
   Regra do Daniel (21/12/2026): demanda adjudicada não precisa de formulário quando existe laudo anterior
   compatível com a matrícula. O laudo anterior (PDF do SIMIL, "Laudo de Avaliação" gerado pelo JasperReports)
   é lido campo a campo, comparado com a matrícula lida pelos agentes (simil_conferencia.md) e, se for compatível,
   vira o formulário de vistoria já preenchido. Incompatível ou sem laudo anterior: o formulário é preenchido como sempre.

   Uso: const itens = await LaudoAnterior.itensDoPdf(pdfjsLib, bytes);
        const laudo = LaudoAnterior.ler(itens);                       // null se o PDF não é um laudo do SIMIL
        const cmp = LaudoAnterior.comparar(laudo, conferenciaMd, tipologia);
        const f = LaudoAnterior.paraFormulario(laudo, spec, cmp);     // { dados, grupos, avisos }
   Nada aqui inventa valor: cada campo recebe a opção do laudo que existe na lista do formulário; o que não existir fica de fora e vira aviso. */
(function (root) {
  'use strict';

  const s = v => (v === undefined || v === null) ? '' : String(v).trim();
  const nrm = t => s(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const chave = t => nrm(t).replace(/[.;:]+$/, '').replace(/\s*([,/()-])\s*/g, '$1');
  const numBR = t => {
    const m = s(t).replace(/R\$\s*/, '').match(/-?\d[\d.]*(?:,\d+)?/); if (!m) return NaN;
    if (!m[0].includes(',') && /^\d+\.\d{1,2}$/.test(m[0])) return Number(m[0]);   // "99.30m²": ponto decimal
    return Number(m[0].replace(/\./g, '').replace(',', '.'));
  };
  const decBR = n => Number.isFinite(n) ? n.toFixed(2).replace('.', ',') : '';
  const so = t => s(t).replace(/\D/g, '').replace(/^0+(?=\d)/, '');

  // ---------- PDF -> itens de texto com posição (pdf.js, no navegador ou no Node) ----------
  async function itensDoPdf(pdfjsLib, bytes) {
    const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
    const out = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const pg = await pdf.getPage(p), alt = pg.getViewport({ scale: 1 }).height;
      const c = await pg.getTextContent();
      c.items.forEach(it => { if (it.str && it.str.trim()) out.push({ p, s: it.str.replace(/\s+/g, ' ').trim(), x: it.transform[4], y: alt - it.transform[5], w: it.width }); });
    }
    return out;
  }

  // ---------- leitura ----------
  const CABECALHO = /^(Modelo|Grupo|Grau de Sigilo|Folha|nº|Laudo de Avaliação|Simplificado de uso Restrito|#INTERNO.*|\d+ de \d+|.*\d{4}\.\d{4}\.\d{9}\/\d{4}.*)$/;
  const SECOES = [
    ['identificacao', /^INTRODUÇÃO \/ IDENTIFICAÇÃO$/], ['regiao', /^CARACTERISTICAS DA REGIÃO$/i], ['caracterizacao', /^CARACTERIZAÇÃO DO IMÓVEL$/],
    ['unidade', /^Unidade Avalianda$/], ['edificacao', /^Edificação$/], ['predio', /^Prédio$/], ['empreendimento', /^Empreendimento\/condomínio$/i],
    ['terrenoUnidade', /^Terreno da Unidade$/], ['terrenoEmp', /^Terreno do Empreendimento$/], ['terreno', /^Terreno$/],
    ['patologias', /^PATOLOGIAS E DEFICIÊNCIAS/], ['manifestacao', /^MANIFESTAÇÃO SOBRE/], ['mercado', /^DIAGNÓSTICO RESUMIDO DE MERCADO$/],
    ['especificacoes', /^ESPECIFICAÇÕES$/], ['resultados', /^RESULTADOS$/], ['signatarios', /^SIGNATÁRIOS$/], ['documentos', /^DOCUMENTOS REFERENTE/],
    ['informacoes', /^INFORMAÇÕES COMPLEMENTARES$/], ['fotos', /^RELATÓRIO FOTOGRÁFICO$/]
  ];

  function ler(itens) {
    if (!Array.isArray(itens) || !itens.length) return null;
    const texto = itens.map(i => i.s).join(' ');
    if (!/Laudo de Avalia[çc][ãa]o/.test(texto) || !/CARACTERIZAÇÃO DO IMÓVEL/.test(texto)) return null;
    // ordem de leitura: página, linha (y), coluna (x); fora o cabeçalho que se repete em cada folha
    const pos = i => i.p * 100000 + i.y;
    const inicio = itens.filter(i => /^INTRODUÇÃO \/ IDENTIFICAÇÃO$/.test(i.s)).map(pos).sort((a, b) => a - b)[0] || 0;   // laudos antigos trazem antes a planilha do modelo
    const grupoIt = itens.find(i => /^(Unidade em Prédio|Unidade Isolada Construção|Terreno|Unidade Isolada.*)$/.test(i.s) && i.y < 70 && pos(i) >= inicio - 100000);
    const corpo = itens.filter(i => pos(i) >= inicio && !(i.y < 70 && CABECALHO.test(i.s)));
    const secoes = [];
    // título de seção fica sozinho na linha ("Terreno" de "Locação no / Terreno" não é seção)
    corpo.forEach(i => { const sec = SECOES.find(([, re]) => re.test(i.s)); if (sec && i.x < 20 && !corpo.some(o => o !== i && o.p === i.p && Math.abs(o.y - i.y) < 4)) secoes.push({ nome: sec[0], pos: pos(i) }); });
    secoes.sort((a, b) => a.pos - b.pos);
    const faixa = nome => { const k = secoes.findIndex(x => x.nome === nome); if (k < 0) return null; return [secoes[k].pos, k + 1 < secoes.length ? secoes[k + 1].pos : Infinity]; };
    const rotulos = new Set();   // tudo que é rótulo não é valor
    const L = { itens: corpo, faixa, pos, rotulos };

    const laudo = { grupo: grupoIt ? grupoIt.s : '', campos: {}, avisos: [] };
    const reg = (k, v) => { if (s(v) !== '') laudo.campos[k] = s(v); };
    // valor = itens logo abaixo do rótulo, na mesma coluna (começam até 4 pt antes do rótulo e antes do próximo rótulo da linha)
    // A célula acaba quando a coluna fica mais de 12 pt sem texto (a próxima linha de rótulos vem ~30 pt abaixo).
    // Pedaços de rótulo em duas linhas ("Qtd Unidades no / Andar", "Locação no / Terreno") são pulados.
    const valorDe = (sec, re, { n = 0, primeiro = 24 } = {}) => {
      const fx = sec ? faixa(sec) : [inicio, Infinity]; if (!fx) return '';
      const cand = corpo.filter(i => pos(i) > fx[0] && pos(i) < fx[1] && re.test(i.s));
      const r = cand[n]; if (!r) return '';
      rotulos.add(r.s);
      const vizinhos = corpo.filter(i => i.p === r.p && Math.abs(i.y - r.y) < 6 && i.x > r.x + 2).sort((a, b) => a.x - b.x);
      const fim = vizinhos.length ? vizinhos[0].x - 3 : Infinity;
      const col = corpo.filter(i => i.p === r.p && i.y > r.y + 3 && i.y <= r.y + 80 && i.x >= r.x - 4 && i.x < fim && pos(i) < fx[1]).sort((a, b) => a.y - b.y || a.x - b.x);
      const out = []; let ref = r.y, achou = false;
      for (const i of col) {
        if (!achou && ehRotulo(i.s) && i.y - ref <= 12) { ref = i.y; continue; }
        if (i.y - ref > (achou ? 12 : primeiro)) break;
        if (achou && ehRotulo(i.s)) break;
        out.push(i.s); ref = i.y; achou = true;
      }
      return out.join(' ').replace(/\s+/g, ' ').trim();
    };
    const ehRotulo = t => rotulos.has(t) || ROTULOS.some(re => re.test(t));
    laudo._valorDe = valorDe;

    // identificação
    reg('categoria', valorDe('identificacao', /^Categoria$/));
    reg('uf', valorDe('identificacao', /^UF$/));
    reg('municipio', valorDe('identificacao', /^Município do Imóvel$/));
    reg('bairro', valorDe('identificacao', /^Bairro$/));
    reg('endereco', valorDe('identificacao', /^Endereço do Imóvel$/));
    reg('cep', valorDe('identificacao', /^CEP$/));
    reg('cadMunicipal', valorDe('identificacao', /^Cad\. Municipal$/));
    // coordenadas: linha abaixo de Hemisfério/Graus/Min/Seg
    const hem = corpo.find(i => /^Hemisfério$/.test(i.s));
    if (hem) {
      const lin = corpo.filter(i => i.p === hem.p && i.y > hem.y + 4 && i.y < hem.y + 20).sort((a, b) => a.x - b.x).map(i => i.s);
      const g = lin.filter(t => /^\d+º$/.test(t)).map(t => parseInt(t, 10)), m = lin.filter(t => /^\d+'$/.test(t)).map(t => parseInt(t, 10)), se = lin.filter(t => /^\d+(,\d+)?"$/.test(t)).map(t => numBR(t));
      if (g.length === 2 && m.length === 2 && se.length === 2) {
        const sul = lin.some(t => /^Sul$/i.test(t));
        laudo.coordenadas = [(sul ? -1 : 1) * (g[0] + m[0] / 60 + se[0] / 3600), -(g[1] + m[1] / 60 + se[1] / 3600)].map(v => Math.round(v * 1e6) / 1e6);
      }
    }
    // região
    ['Infra-Estrutura Urbana', 'Serviços Públicos e Comunitários', 'Usos Predominantes no Logradouro', 'Padrão das Edificações na Região', 'Via de Acesso ao Endereço', 'Região no Contexto Urbano', 'Influências Valorizantes', 'Influências Desvalorizantes']
      .forEach(r => reg('regiao:' + r, valorDe('regiao', new RegExp('^' + r.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '$'))));

    // unidade (apartamento) ou edificação (casa)
    const U = faixa('unidade') ? 'unidade' : 'edificacao';
    laudo.tipo = faixa('unidade') ? 'predio' : faixa('edificacao') ? 'isolada' : '';
    const pega = (k, re, o) => reg(k, valorDe(U, re, o));
    pega('vistoria', /^Vistoria$/); pega('dataVistoria', /^Data da( Vistoria)?$/); pega('ocupacao', /^Ocupação$/);
    pega('uso', /^Uso( da Unidade)?$/); pega('posicaoFisica', /^Posição Física$/);
    pega('qtdAndar', /^Qtd Unidades no$/); pega('orientacao', /^Orientação Solar$/); pega('vista', /^Vista( Panorâmica)?$/);
    pega('pavUnidade', /^(Nº pav\. da Unidade|Qtd Pavimentos da Unidade)$/); pega('coberturaUnid', /^Unidade Cobertura\?$/);
    pega('taxaCondominio', /^Taxa de Condomínio/); pega('fracao', /^Fração Ideal$/);
    pega('paredes', /^Paredes$/); pega('padrao', /^Padrão de Acabamento$/); pega('conservacao', /^Estado de Conservação$/);
    pega('implantacaoInsercao', /^Implantação\/Inserção$/); pega('teto', /^Teto$/); pega('cobertura', /^Cobertura$/);
    pega('paredesExternas', /^Paredes Externas$/); pega('fachada', /^Fachada Principal$/); pega('demaisFachadas', /^Demais Fachadas$/);
    pega('esquadrias', /^Esquadrias Fachada Principal$/); pega('demaisEsquadrias', /^Demais Esquadrias$/);
    pega('idade', /^Idade Estimada \(Anos\)$/);
    pega('locacao', /^Locação no$/);
    pega('armarios', /^Compartimentos com Armários$/); pega('saloes', /^Salões de Lazer$/);
    ['Nº Subsolos', 'Nº Térreos', 'Nº Mezanimos', 'Nº Sobrelojas', 'Nº Pav Outros', 'Nº Coberturas'].forEach(r => pega('pav:' + r, new RegExp('^' + r + '$')));
    // andar: o rótulo da 1ª linha (o "Andar" de "Qtd Unidades no / Andar" fica logo abaixo de "Qtd Unidades no")
    const qtd = corpo.find(i => /^Qtd Unidades no$/.test(i.s));
    const andares = corpo.filter(i => /^Andar$/.test(i.s) && !(qtd && i.p === qtd.p && Math.abs(i.x - qtd.x) < 3 && i.y - qtd.y > 0 && i.y - qtd.y < 15));
    if (andares.length) { const n = corpo.indexOf(andares[0]); laudo.campos.andar = valorDe(U, /^Andar$/, { n: corpo.filter(i => /^Andar$/.test(i.s) && corpo.indexOf(i) < n && pos(i) > (faixa(U) || [0])[0]).length }); }
    // pisos e paredes (Áreas Molhadas / Secas): casa traz "Pisos | Paredes Internas | Pisos"; apartamento "Pisos Secos | Pisos Molhados | Paredes Molhadas"
    pega('pisosSecos', /^Pisos\s+Secos$/); pega('pisosMolhados', /^Pisos Molhados$/); pega('paredesMolhadas', /^Paredes Molhadas$/);
    // vagas
    const vagas = (() => {
      const cab = corpo.find(i => /^(Nº de Vagas Cobertas|Vagas de Garagem Definidas)$/.test(i.s)); if (!cab) return null;
      const linhas = corpo.filter(i => i.p === cab.p && i.y > cab.y + 4 && i.y < cab.y + 45 && /^\d+$/.test(i.s)).sort((a, b) => a.y - b.y || a.x - b.x);
      if (!linhas.length) return null;
      const y0 = linhas[0].y; return linhas.filter(i => Math.abs(i.y - y0) < 4).sort((a, b) => a.x - b.x).map(i => parseInt(i.s, 10));
    })();
    laudo.vagas = vagas;
    if (laudo.tipo === 'isolada') {   // Total Cobertas / Total Descobertas / Total vêm na mesma linha da taxa de condomínio
      const tc = corpo.find(i => /^Total Cobertas$/.test(i.s)), td = corpo.find(i => /^Total Descobertas$/.test(i.s));
      const abaixo = r => r ? corpo.filter(i => i.p === r.p && Math.abs(i.x - r.x) < 4 && i.y > r.y + 4 && i.y < r.y + 25 && /^\d+$/.test(i.s))[0] : null;
      const a = abaixo(tc), b = abaixo(td); laudo.vagas = a || b ? [a ? +a.s : 0, b ? +b.s : 0] : null;
    }
    // áreas averbadas: primeira linha de números abaixo do título
    const linhaAreas = titulo => {
      const t = corpo.find(i => new RegExp('^' + titulo).test(i.s)); if (!t) return null;
      const rot = corpo.filter(i => i.p === t.p && i.y > t.y + 4 && i.y < t.y + 30 && !/^\d/.test(i.s));
      const nums = corpo.filter(i => i.p === t.p && i.y > t.y + 4 && i.y < t.y + 45 && /^\d[\d.]*,\d{2}$/.test(i.s)).sort((a, b) => a.y - b.y);
      if (!nums.length) return {};
      const y0 = nums[0].y, lin = nums.filter(i => Math.abs(i.y - y0) < 4);
      // cada número fica sob a coluna cujo rótulo começa logo antes dele
      const cols = rot.filter(i => /Privativa|Comuns|Total/.test(i.s)).sort((a, b) => a.x - b.x).filter((c, k, arr) => !k || c.x - arr[k - 1].x > 8);
      const o = {}; lin.forEach(n => { const c = cols.filter(c => c.x <= n.x + 70).pop(); if (c) o[nrm(c.s)] = numBR(n.s); });
      return o;
    };
    laudo.areasAverbadas = linhaAreas('Áreas de Construção Averbadas');
    laudo.areasTotais = linhaAreas('Áreas de Construção Totais');
    // divisão interna e equipamentos
    laudo.divisao = valorDe(null, /^Divisão Interna$/);
    laudo.equipamentos = valorDe(null, /^Equipamentos da Unidade/, { primeiro: 45 });

    // prédio (apartamento)
    const pr = (k, re, o) => reg(k, valorDe('predio', re, o));
    pr('insercao', /^Implantação\/ ?Inserção$/); pr('destinacao', /^Destinação$/); pr('pavPredio', /^Nº de Pavimentos$/); pr('subsolos', /^Nº de Subsolos$/);
    pr('elevadores', /^Nº de Elevadores$/); pr('unidPredio', /^Nº de Unid\.?$/); pr('ocupTerreo', /^Ocupação Térreo$/); pr('conservPredio', /^Estado Conservação$/);
    pr('idadePredio', /^Idade Estimada \(Anos\)$/); pr('fachadaP', /^Acabamento Fachada Principal$/); pr('demaisFachadasP', /^Acabamento Demais Fachadas$/);
    pr('esquadriasP', /^Esquadrias Fachada Principal$/); pr('demaisEsquadriasP', /^Esquadrias Demais Fachadas$/); pr('pisoCirc', /^Piso Áreas de Circulação$/);
    pr('paredeCirc', /^Paredes Áreas de Circulação$/); pr('caracCobertura', /^Caracterização da Cobertura$/); pr('padraoPredio', /^Padrão Acabamento$/);
    // empreendimento
    const em = (k, re, o) => reg(k, valorDe('empreendimento', re, o));
    em('nPredios', /^Nº (de )?Prédios$/); em('totalUnidades', /^Total de( Unidades)?$/); em('ocupTerreno', /^Ocupação do Terreno$/);
    em('padraoEmp', /^Padrão do Empreendimento$/); em('infraEmp', /^Infra-Estrutura$/); em('conservEmp', /^Estado de Conservação$/);
    // terreno da unidade (casa) e do empreendimento
    const ter = (sec, p) => {
      const t = (k, re, o) => reg(p + k, valorDe(sec, re, o));
      t('area', /^Área ?\(m²\)$/); t('testada', /^Testada ?\(m\)$/); t('profundidade', /^Profundidade( Equivalente)?( ?\(m\))?$/); t('posicao', /^Posição$/);
      t('cota', /^Cota ?\/ ?Greide$/); t('formato', /^Formato Aproximado$/); t('inclinacao', /^Inclinação$/); t('cercamento', /^Cercamento$/);
      t('cercFrente', /^Cercamento Frente$/); t('cercLateral', /^Cercamento Laterais\/Fundos$/); t('vocacao', /^Vocação Principal$/);
      t('controle', /^Controle (de )?Acesso$/); t('lados', /^Lados do Terreno$/);
    };
    ter('terrenoUnidade', 'tu:'); ter(faixa('terrenoEmp') ? 'terrenoEmp' : 'terreno', 'te:');
    // patologias, mercado, especificações e resultados
    ['Vícios de Construção Graves', 'Outros Danos Graves', 'Estabilidade e Solidez', 'Condições de Habitabilidade'].forEach(r => reg('pat:' + r, valorDe('patologias', new RegExp('^' + r + '$'))));
    reg('conformidade', (corpo.find(i => /^(Aparenta|Não Aparenta) Conformidade/.test(i.s)) || {}).s);
    reg('performance', valorDe('mercado', /^Performance Percebida$/)); reg('ofertas', valorDe('mercado', /^Nível de Ofertas/)); reg('liquidez', valorDe('mercado', /^L[íi]quidez Inferida/));
    reg('metodo', valorDe('especificacoes', /^Método$/)); reg('fundamentacao', valorDe('especificacoes', /^Grau de Fundamentação$/)); reg('precisao', valorDe('especificacoes', /^Grau de Precisão$/));
    reg('dataReferencia', valorDe('resultados', /^Data de Referência da Avaliação$/));
    const va = corpo.find(i => /^Valor de Avaliação R\$/.test(i.s)); if (va) { const v = corpo.find(i => i.p === va.p && Math.abs(i.y - va.y) < 4 && i.x > va.x + 10); reg('valorAvaliacao', (v ? v.s : va.s).replace(/^Valor de Avaliação R\$\s*/, '').replace(/\s*\(.*$/, '')); }
    // documentos: "Matrícula da unidade 38048 / 2 / RJ / SÃO GONÇALO / 19/04/2012 /"
    const mat = corpo.find(i => /^Matr[íi]cula (da unidade|do im[óo]vel|n)/i.test(i.s));
    if (mat) { const p = mat.s.replace(/^Matr[íi]cula[^\d]*/i, '').split('/').map(x => x.trim()); laudo.matricula = { numero: p[0] || '', oficio: p[1] || '', uf: p[2] || '', comarca: p[3] || '', data: p.slice(4, 7).join('/').replace(/\/+$/, '') }; }
    const fx = faixa('informacoes'); laudo.informacoes = fx ? corpo.filter(i => pos(i) > fx[0] && pos(i) < fx[1]).sort((a, b) => pos(a) - pos(b) || a.x - b.x).map(i => i.s).join(' ') : '';
    laudo.numero = (itens.find(i => /^\d{4}\.\d{4}\.\d{9}\/\d{4}\./.test(i.s)) || {}).s || '';
    return laudo;
  }
  const ROTULOS = [/^(Latitude|Longitude|Longitude Oeste|Hemisfério|Graus|Min|Seg|Datum|CEP|Cad\. Municipal|Finalidade|Objetivo|Interessado|Vistoria|Data da|Data da Vistoria|Ocupação|Uso|Uso da Unidade|Teto|Cobertura|Posição Física|Andar|Qtd Unidades no|Orientação Solar|Vista|Vista Panorâmica|Nº pav\. da Unidade|Unidade Cobertura\?|Taxa de Condomínio|Fração Ideal|Paredes|Acabamentos|Padrão de Acabamento|Estado de Conservação|Pisos|Pisos Secos|Pisos Molhados|Paredes Molhadas|Paredes Internas|Áreas Molhadas|Áreas Secas|Locação no|Terreno|Total|\(R\$\)|Total Cobertas|Total Descobertas|Vagas de Garagem Definidas|Livres|Independentes|Livres \/|Bloqueadas\/Bloqu|eantes|Bloqueadas\/Bloqueantes|Total Geral|Nº de Vagas Cobertas|Nº de Vagas Descobertas|Qtd Pavimentos da Unidade|Idade Estimada \(Anos\))$/];

  // ---------- opções do formulário ----------
  function opcao(valor, opcoes) {
    const v = chave(valor); if (!v || !opcoes || !opcoes.length) return '';
    const ks = opcoes.map(o => [o, chave(o)]);
    let m = ks.find(([, k]) => k === v); if (m) return m[0];
    m = ks.find(([, k]) => k.replace(/\.$/, '') === v.replace(/\.$/, '')); if (m) return m[0];
    m = ks.filter(([, k]) => k.length > 4 && (v.startsWith(k) || k.startsWith(v))).sort((a, b) => b[1].length - a[1].length)[0]; if (m) return m[0];
    return '';
  }
  const lista = (t, opcoes) => s(t).replace(/\.$/, '').split(/,\s*(?![^()]*\))/).map(x => x.trim()).filter(Boolean).map(x => [x, opcao(x, opcoes)]);
  function faixaParaAnos(t) {   // "<= 5" -> 5; "> 10 <= 20" -> 15 (meio da faixa); "> 100" -> 100; "Na Planta" -> 0
    const v = s(t).replace(/\s+/g, ' ');
    if (/planta/i.test(v)) return 0;
    let m = v.match(/^<=\s*(\d+)$/); if (m) return +m[1];
    m = v.match(/^>\s*(\d+)\s*<=\s*(\d+)$/); if (m) return Math.round((+m[1] + +m[2]) / 2);
    m = v.match(/^>\s*(\d+)$/); if (m) return +m[1];
    return NaN;
  }
  // cômodos da "Divisão Interna": nome do laudo -> chave do formulário
  const COMODOS = [
    [/^quartos? de empregad/, 'quartoEmpregada'], [/^banheiros? privativos? de empregad/, 'banheiroEmpregada'], [/^banheiros? de servico/, 'banheiroServico'],
    [/^banheiros? privativos?|^banheiros? de suite|^suites?$/, 'banheirosSuite'], [/^banheiros? sociais|^banheiros? social/, 'banheirosSociais'],
    [/^quartos?$|^dormitorios?$/, 'quartos'], [/^salas?$/, 'salas'], [/^copas?[-/ ]cozinhas? conjugadas?/, 'copaCozinhaConjugada'], [/^cozinhas? americanas?/, 'cozinhaAmericana'],
    [/^cozinhas?[-/ ]areas? (de )?servicos? conjugadas?/, 'cozinhaAServicoConjugada'], [/^cozinhas?$/, 'cozinhas'], [/^areas? de servicos? descobertas?/, 'areaServicoDescoberta'],
    [/^areas? de servicos?$/, 'areasServico'], [/^sacadas?|^varandas?|^sacadas?\/varandas?/, 'varandas'], [/^lavabos?$/, 'lavabos'], [/^closets?$/, 'closet'], [/^copas?$/, 'copa'],
    [/^despensas?|^depositos?/, 'despensaDeposito'], [/^escritorios?|^gabinetes?/, 'escritorio'], [/^hall/, 'hall'], [/^mezaninos?$/, 'mezanino'], [/^terracos?$/, 'terraco']
  ];

  // ---------- comparação com a matrícula ----------
  const TIPOS_LOGR = /^(r|rua|av|avenida|al|alameda|tv|travessa|trav|est|estr|estrada|etr|rod|rodovia|pc|pca|praca|lgo|largo|vl|vila|ld|ladeira|pq|parque|bc|beco|cam|caminho|serv|servidao)\.?$/;
  const PALAVRAS_FRACAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
  const tokensLogr = t => nrm(t).replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(Boolean).filter((w, k) => !(k === 0 && TIPOS_LOGR.test(w)) && !PALAVRAS_FRACAS.has(w));
  const nomesAlternativos = t => [t, ...[...s(t).matchAll(/\((?:antig[ao]\s+)?([^)]+)\)/gi)].map(m => m[1])];
  function semelhanca(a, b) {
    const A = tokensLogr(a), B = tokensLogr(b); if (!A.length || !B.length) return 0;
    const casa = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)));
    const n = A.filter(x => B.some(y => casa(x, y))).length;
    return n / Math.max(A.length, B.length);
  }
  const unidadeDe = t => { const v = nrm(t).replace(/([a-z])(\d)/g, '$1 $2').replace(/\b(quadra|qd|lote|lt)\.?\s*[0-9a-z-]+/g, ' ').replace(/\b(unidade|apto|apt|apartamento|ap|casa|sala|loja|lote|bloco|bl|blc|n[ºo°]?)\b\.?/g, ' ').replace(/[^a-z0-9 ]/g, ' ').trim(); return v.split(/\s+/).filter(Boolean).map(x => /^\d+$/.test(x) ? x.replace(/^0+(?=\d)/, '') : x); };
  function campoConf(md, bloco, campo) { const m = bloco.match(new RegExp('\\| ' + campo + ' \\| ([^|]+) \\|')); return m ? m[1].trim() : ''; }

  function comparar(laudo, md, tipologia) {
    const motivos = [], avisos = [], ok = [];
    if (!laudo) return { compativel: false, motivos: ['não há laudo anterior legível'], avisos, ok, matricula: {} };
    md = s(md).replace(/\r/g, '');
    const blocos = md.split(/\n(?=## )/);
    const bm = blocos.find(b => /^## .* — matr[ií]cula/i.test(b));
    if (!bm) return { compativel: false, motivos: ['a matrícula ainda não foi lida (simil_conferencia.md sem bloco de matrícula)'], avisos, ok, matricula: {} };
    const M = {
      arquivo: (bm.match(/^## ([^\n]+?) — /) || [])[1] || 'matrícula', numero: campoConf(md, bm, 'matricula_numero'), logradouro: campoConf(md, bm, 'endereco_logradouro'),
      numeroImovel: campoConf(md, bm, 'endereco_numero'), complemento: campoConf(md, bm, 'complemento_unidade'), bloco: campoConf(md, bm, 'bloco'),
      privativa: numBR(campoConf(md, bm, 'area_privativa_m2')), construida: numBR(campoConf(md, bm, 'area_construida_m2')), total: numBR(campoConf(md, bm, 'area_total_m2')),
      terrenoPriv: numBR(campoConf(md, bm, 'area_terreno_privativo_m2')), terrenoCond: numBR(campoConf(md, bm, 'area_terreno_condominio_m2')), terreno: numBR(campoConf(md, bm, 'area_terreno_m2')),
      fracao: campoConf(md, bm, 'fracao_ideal'), testada: numBR(campoConf(md, bm, 'testada_m'))
    };
    // 1) tipo do imóvel
    const fam = /apart|sala|loja|vaga|predio/i.test(s(tipologia)) ? 'predio' : /casa|sobrado/i.test(s(tipologia)) ? 'isolada' : '';
    if (fam && laudo.tipo && fam !== laudo.tipo) motivos.push(`o laudo anterior é de ${laudo.grupo || laudo.tipo}, e a OS é de ${tipologia}`);
    // 2) número da matrícula
    const nL = so(laudo.matricula && laudo.matricula.numero), nM = so(M.numero);
    if (nL && nM) { if (nL === nM) ok.push(`matrícula ${M.numero} é a mesma citada no laudo anterior`); else motivos.push(`o laudo anterior cita a matrícula ${laudo.matricula.numero} e a matrícula da OS é ${M.numero}`); }
    else if (!nL) avisos.push('o laudo anterior não cita o número da matrícula: comparei só endereço, unidade e áreas');
    // 3) endereço: número do imóvel e logradouro
    const end = s(laudo.campos.endereco), pe = end.replace(/\.$/, '').split(',').map(x => x.trim());
    const logL = pe[0] || '', numL = so(pe[1]), complL = pe.slice(2).join(' ');
    const numM = so(M.numeroImovel);
    if (numL && numM && numL !== numM) motivos.push(`número do imóvel diferente: laudo ${pe[1]}, matrícula ${M.numeroImovel}`);
    const sem = Math.max(...nomesAlternativos(M.logradouro).map(x => semelhanca(logL, x)));
    if (logL && M.logradouro) {
      if (sem >= 0.5) ok.push(`endereço confere (${logL}${numL ? ', ' + pe[1] : ''})`);
      else if (nL && nL === nM) avisos.push(`logradouro do laudo anterior ("${logL}") não bate com o da matrícula ("${M.logradouro}"): a matrícula é a mesma, confira se a rua mudou de nome`);
      else motivos.push(`logradouro diferente: laudo "${logL}", matrícula "${M.logradouro}"`);
    }
    // 4) unidade (apto, casa, bloco)
    const uL = unidadeDe(complL), uM = unidadeDe([M.complemento, M.bloco].filter(Boolean).join(' '));
    if (uL.length && uM.length) {
      // nº da unidade (1º número depois de unidade/apto/casa...) e torre/bloco, quando os dois lados trazem
      const principal = t => { const m = nrm(t).match(/(?:unidade|apto|apt|apartamento|ap|casa|sala|loja)\.?\s*(?:n[ºo°]\.?\s*)?0*(\d+)/); return m ? m[1] : ''; };
      const torre = t => { const m = nrm(t).match(/(?:torre|bloco|bl|blc)\.?\s*(?:n[ºo°]\.?\s*)?0*([0-9a-z]+)/); return m ? m[1] : ''; };
      const textoM = [M.complemento, M.bloco].filter(Boolean).join(' ');
      const pL = principal(complL), pM = principal(textoM), tL = torre(complL), tM = torre(textoM);
      const todos = pL && pM ? pL === pM && (!tL || !tM || tL === tM) : (uM.every(x => uL.includes(x)) || uL.every(x => uM.includes(x)));
      if (todos) ok.push(`unidade confere (${complL} × ${[M.complemento, M.bloco].filter(Boolean).join(' ')})`);
      else motivos.push(`unidade diferente: laudo "${complL}", matrícula "${[M.complemento, M.bloco].filter(Boolean).join(' ')}"`);
    }
    // 5) área da unidade (privativa no apartamento, construída/total na casa): até 5% de diferença
    const aL = laudo.areasAverbadas || {}, areaLaudo = laudo.tipo === 'predio' ? (aL['privativa da unidade'] ?? aL['privativa unidade']) : (aL['total averbada'] ?? aL['privativa unidade']);
    const areaMat = laudo.tipo === 'predio' ? (Number.isFinite(M.privativa) ? M.privativa : M.construida) : (Number.isFinite(M.construida) ? M.construida : M.privativa);
    if (Number.isFinite(areaLaudo) && Number.isFinite(areaMat)) {
      const d = Math.abs(areaLaudo - areaMat) / areaMat;
      if (d <= 0.05) ok.push(`área da unidade confere (laudo ${decBR(areaLaudo)} m², matrícula ${decBR(areaMat)} m²)`);
      else motivos.push(`área da unidade diferente: laudo ${decBR(areaLaudo)} m², matrícula ${decBR(areaMat)} m² (${Math.round(d * 100)}%)`);
    } else if (Number.isFinite(areaLaudo)) avisos.push(`a matrícula não traz a área construída da unidade; o laudo anterior traz ${decBR(areaLaudo)} m²`);
    // 6) terreno e fração: a matrícula vale; diferença vira aviso
    const tl = numBR(laudo.campos['tu:area']), te = numBR(laudo.campos['te:area']);
    if (Number.isFinite(tl) && Number.isFinite(M.terrenoPriv) && Math.abs(tl - M.terrenoPriv) / M.terrenoPriv > 0.05) avisos.push(`terreno da unidade: laudo ${decBR(tl)} m², matrícula ${decBR(M.terrenoPriv)} m². Vale a matrícula.`);
    const tm = Number.isFinite(M.terrenoCond) ? M.terrenoCond : M.terreno;
    if (Number.isFinite(te) && Number.isFinite(tm) && Math.abs(te - tm) / tm > 0.05) avisos.push(`terreno do empreendimento: laudo ${decBR(te)} m², matrícula ${decBR(tm)} m². Vale a matrícula.`);
    const fr = t => { const m = s(t).match(/(\d[\d.,]*)\s*\/\s*(\d[\d.,]*)/); if (m) return numBR(m[1]) / numBR(m[2]); const n = numBR(t); return n > 0 && n < 1 ? n : NaN; };
    const fL = fr(laudo.campos.fracao), fM = fr(M.fracao);
    if (Number.isFinite(fL) && Number.isFinite(fM) && fL > 0) { if (Math.abs(fL - fM) / fM > 0.01) avisos.push(`fração ideal: laudo ${laudo.campos.fracao}, matrícula ${M.fracao}`); else ok.push('fração ideal confere'); }
    return { compativel: motivos.length === 0, motivos, avisos, ok, matricula: M };
  }

  // ---------- laudo -> dados do formulário de vistoria ----------
  // Regras de adjudicada que valem por cima do laudo (confirmadas pelo Daniel em 21/12/2026). Acompanhante fica em branco: não há comprovante.
  const ADJ = {
    tipoVistoria: 'Somente Externa', ocupacao: 'Não Constatado', acompanhante: '', acompanhanteTratamento: '', horaInicio: '', horaFim: '',
    pisosMolhadas: 'Outros, Vide Inform. Compl.', paredesMolhadas: 'Outros, Vide Inform. Compl.', pisoSecas: 'Outros, Vide Inform. Compl.',
    patEstabilidade: 'Aparentemente Possui', patHabitabilidade: 'Aparentemente Possui',   // Daniel 21/12/2026: já são imóveis do banco
    performancePercebida: 'Sem Destaque', nivelOferta: 'Sem Destaque', liquidezInferida: 'Sem Destaque', estadoConservacao: 'Regular (reparos simples)'
  };

  function paraFormulario(laudo, spec, cmp, opc) {
    opc = opc || {};
    const dados = {}, grupos = {}, avisos = [], origem = {};
    const campos = {}; (spec.secoes || []).forEach(sc => sc.campos.forEach(c => { campos[c.chave] = c; }));
    const ops = c => c.opcoes || (spec.listas || {})[c.lista] || null;
    const C = laudo.campos;
    const por = (k, v, de) => {
      const c = campos[k]; if (!c || v === undefined || v === null || s(v) === '') return;
      let val = s(v);
      if (['radio', 'lista'].includes(c.tipo)) { const o = opcao(val, ops(c)); if (!o) { avisos.push(`${c.rotulo}: o laudo anterior diz "${val}", que não existe no formulário. Escolha no formulário.`); return; } val = o; }
      else if (c.tipo === 'sim_nao') { val = /^s/i.test(val) ? 'Sim' : 'Não'; }
      else if (c.tipo === 'numero') { const n = numBR(val); if (!Number.isFinite(n)) return; val = String(Math.round(n)); }
      else if (c.tipo === 'decimal') { const n = numBR(val); if (!Number.isFinite(n) || n <= 0) return; val = decBR(n); }
      dados[k] = val; origem[k] = de || 'laudo';
    };
    const predio = laudo.tipo === 'predio';
    // unidade / edificação
    por('uso', C.uso); por('posicaoFisica', C.posicaoFisica); por('andar', C.andar); por('unidadesAndar', C.qtdAndar);
    por('orientacao', C.orientacao); por('vista', C.vista); por('pavimentosUnidade', C.pavUnidade); por('cobertura', C.coberturaUnid);
    if (numBR(C.taxaCondominio) > 0) por('condominioValor', C.taxaCondominio);
    por('paredesInternas', C.paredes); por('padraoAcabamento', C.padrao); por('estadoConservacao', C.conservacao);
    if (!predio) {
      por('insercao', C.implantacaoInsercao); por('implantacao', C.locacao); por('teto', C.teto); por('cobertura', C.cobertura);
      por('paredesExternas', C.paredesExternas); por('fachadaPrincipal', C.fachada); por('fachadaDemais', C.demaisFachadas);
      por('esquadriasPrincipal', C.esquadrias); por('esquadriasDemais', C.demaisEsquadrias);
      [['pavSubsolo', 'Nº Subsolos'], ['pavTerreo', 'Nº Térreos'], ['pavMezanino', 'Nº Mezanimos'], ['pavSobreloja', 'Nº Sobrelojas'], ['pavSuperiores', 'Nº Pav Outros'], ['pavCobertura', 'Nº Coberturas']]
        .forEach(([k, r]) => { const n = numBR(C['pav:' + r]); if (campos[k] && Number.isFinite(n)) { dados[k] = String(n); origem[k] = 'laudo'; } else if (campos[k] && k !== 'pavTerreo') { dados[k] = '0'; origem[k] = 'laudo'; } else if (campos[k]) avisos.push('Pavimentos: o laudo anterior deixou "Nº Térreos" em branco; o formulário fica com o padrão (1). Confira.'); });
      if (laudo.vagas) { dados.vagasCobertas = String(laudo.vagas[0] || 0); dados.vagasDescobertas = String(laudo.vagas[1] || 0); }
      if (numBR(C.armarios) > 0) por('armariosComodos', C.armarios);
      if (numBR(C.saloes) > 0) por('outrosSaloesQtd', C.saloes);
    } else {
      if (laudo.vagas && laudo.vagas.length >= 6) { const [cl, cb, , dl, db] = laudo.vagas; dados.vagasCobertasLivres = String(cl); dados.vagasCobertasBloqueadas = String(cb); dados.vagasDescobertasLivres = String(dl); dados.vagasDescobertasBloqueadas = String(db); }
      por('predioPavimentos', C.pavPredio); por('predioUnidades', C.unidPredio); por('predioSubsolos', C.subsolos); por('predioElevadores', C.elevadores);
      por('predioConservacao', C.conservPredio); por('predioDestinacao', C.destinacao); por('predioPadrao', C.padraoPredio); por('insercao', C.insercao);
      por('esquadriasPrincipal', C.esquadriasP); por('esquadriasDemais', C.demaisEsquadriasP); por('fachadaPrincipal', C.fachadaP); por('fachadaDemais', C.demaisFachadasP);
      por('circulacaoPiso', C.pisoCirc); por('circulacaoParede', C.paredeCirc); por('caracterizacaoCobertura', C.caracCobertura);
      if (spec.ocupacao_terreo && C.ocupTerreo) grupos.ocupacao_terreo = multi(C.ocupTerreo, spec.ocupacao_terreo.multi, 'Ocupação do térreo', avisos);
    }
    // idade: faixa do laudo
    const faixa = C.idade || C.idadePredio, anos = faixaParaAnos(faixa);
    if (Number.isFinite(anos)) { dados.idadeAparente = String(anos); origem.idadeAparente = 'laudo'; avisos.push(`Idade aparente: o laudo anterior (${C.dataVistoria || C.dataReferencia || 'sem data'}) dá a faixa "${faixa}"; usei ${anos} anos${/^</.test(s(faixa).trim()) ? ' (limite da faixa)' : ' (meio da faixa)'}. Confira, o imóvel envelheceu desde então.`); }
    // cômodos: a divisão interna do laudo é a lista completa; o que não aparece fica 0
    if (laudo.divisao) {
      Object.keys(campos).filter(k => COMODOS.some(([, ck]) => ck === k)).forEach(k => { dados[k] = '0'; });
      s(laudo.divisao).replace(/\.$/, '').split(/,\s*/).forEach(p => {
        const m = p.match(/^(\d+)\s+(.+)$/); if (!m) return;
        const nome = nrm(m[2]), c = COMODOS.find(([re]) => re.test(nome));
        if (c && campos[c[1]]) { dados[c[1]] = String((+dados[c[1]] || 0) + +m[1]); origem[c[1]] = 'laudo'; }
        else avisos.push(`Divisão interna: "${p}" do laudo anterior não tem campo no formulário.`);
      });
    }
    // equipamentos
    if (spec.equipamentos && laudo.equipamentos) grupos.equipamentos = multi(laudo.equipamentos, spec.equipamentos.multi, 'Equipamentos', avisos);
    // empreendimento
    por('empNrPredios', C.nPredios); por('empTotalUnidades', C.totalUnidades); por('empPadrao', C.padraoEmp); por('empConservacao', C.conservEmp);
    if (spec.ocupacao_terreno && C.ocupTerreno) grupos.ocupacao_terreno = multi(C.ocupTerreno, spec.ocupacao_terreno.multi, 'Ocupação do terreno', avisos);
    if (spec.infra_empreendimento && C.infraEmp) grupos.infra_empreendimento = multi(C.infraEmp, spec.infra_empreendimento.multi, 'Infraestrutura do empreendimento', avisos);
    // terrenos: a matrícula vale (regra de 20/12/2026); sem ela, o laudo
    const M = (cmp && cmp.matricula) || {};
    const area = (k, doLaudo, daMat, rotulo) => {
      if (!campos[k]) return;
      if (Number.isFinite(daMat) && daMat > 0) { dados[k] = decBR(daMat); origem[k] = 'matrícula'; }
      else if (numBR(doLaudo) > 0) { dados[k] = decBR(numBR(doLaudo)); origem[k] = 'laudo'; avisos.push(`${rotulo}: a matrícula não traz, usei a do laudo anterior (${decBR(numBR(doLaudo))} m²).`); }
    };
    if (!predio) {
      area('terrenoArea', C['tu:area'], M.terrenoPriv, 'Área do terreno da unidade');
      por('terrenoTestada', C['tu:testada']); por('terrenoProfundidade', C['tu:profundidade']); por('terrenoPosicao', C['tu:posicao']); por('terrenoCota', C['tu:cota']);
      por('terrenoFormato', C['tu:formato']); por('terrenoInclinacao', C['tu:inclinacao']); por('terrenoVocacao', C['tu:vocacao']); por('terrenoCercamento', C['tu:cercamento']);
      por('terrenoCercFrente', C['tu:cercFrente']); por('terrenoCercLateral', C['tu:cercLateral']);
      if (C['tu:lados'] && campos.terrenoLados) { dados.terrenoLados = s(C['tu:lados']).slice(0, campos.terrenoLados.maxlen || 200); origem.terrenoLados = 'laudo'; }
    }
    const tm = Number.isFinite(M.terrenoCond) ? M.terrenoCond : M.terreno;
    area('empArea', C['te:area'], predio || (Number.isFinite(M.terrenoCond) && M.terrenoCond !== M.terrenoPriv) ? tm : NaN, 'Área do terreno do empreendimento');
    por('empTestada', C['te:testada']); por('empProfundidade', C['te:profundidade']); por('empPosicao', C['te:posicao']); por('empCota', C['te:cota']);
    por('empCercamento', C['te:cercamento']); por('empCercFrente', C['te:cercFrente']); por('empCercLateral', C['te:cercLateral']); por('empControleAcesso', C['te:controle']);
    // patologias e especificação
    por('patViciosGraves', C['pat:Vícios de Construção Graves']); por('patOutros', C['pat:Outros Danos Graves']);
    por('patEstabilidade', C['pat:Estabilidade e Solidez']); por('patHabitabilidade', C['pat:Condições de Habitabilidade']);
    por('metodoEspecificacao', C.metodo);
    dados.imovelReal = 'Aparenta Conformidade Com a Documentação'; origem.imovelReal = 'matrícula';
    // regras de adjudicada por cima
    if (opc.adjudicada !== false) Object.entries(ADJ).forEach(([k, v]) => { if (campos[k]) { dados[k] = v; origem[k] = 'regra de adjudicada'; } });
    return { dados, grupos, avisos, origem };
  }
  function multi(texto, opcoes, rotulo, avisos) {
    const out = [];
    lista(texto, opcoes).forEach(([orig, o]) => { if (o) { if (!out.includes(o)) out.push(o); } else avisos.push(`${rotulo}: "${orig}" do laudo anterior não existe no formulário.`); });
    return out;
  }

  // ---------- decisão única (dashboard e Mac usam a mesma) ----------
  // laudos: [{ arquivo, itens }] dos PDFs de "02 - Documentos"; devolve o laudo mais recente, a comparação e os dados do formulário
  function decidir({ laudos, conferencia, tipologia, spec }) {
    const lidos = [], semTexto = [];
    (laudos || []).forEach(x => { const L = ler(x.itens); if (L) { L.arquivo = x.arquivo; lidos.push(L); } else if (!(x.itens || []).length && /laudo|^LA\d/i.test(x.arquivo)) semTexto.push(x.arquivo); });
    if (!lidos.length) return { estado: 'sem_laudo', semTexto };
    const data = L => { const m = s(L.campos.dataReferencia || L.campos.dataVistoria).match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + m[2] + m[1] : ''; };
    const L = lidos.sort((a, b) => data(b).localeCompare(data(a)))[0];
    const tip = tipologia || (L.tipo === 'predio' ? 'apartamento' : 'casa');
    const cmp = comparar(L, conferencia, tip);
    const base = { arquivo: L.arquivo, data: L.campos.dataReferencia || L.campos.dataVistoria || '', numero: L.numero, ok: cmp.ok, motivos: cmp.motivos, tipologia: tip };
    if (!spec) return Object.assign({ estado: cmp.compativel ? 'compativel' : 'incompativel', avisos: cmp.avisos }, base);
    const f = paraFormulario(L, spec, cmp);
    const r = Object.assign({ dados: f.dados, grupos: f.grupos, origem: f.origem }, base, { avisos: cmp.avisos.concat(f.avisos) });
    r.estado = cmp.compativel ? 'preenchido' : 'incompativel';
    if (!cmp.compativel) { r.seQuiser = { dados: f.dados, grupos: f.grupos }; delete r.dados; delete r.grupos; }
    return r;
  }

  // fotos da adjudicada, como o Daniel faz (11/2026): Fachada primeiro, depois Rua de Acesso; até 6
  function fotosAdjudicada(nomes) {
    const jpg = (nomes || []).filter(n => /\.jpe?g$/i.test(n)).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    const fach = jpg.filter(n => /fachada/i.test(n)), rua = jpg.filter(n => /rua|acesso|logradouro/i.test(n) && !fach.includes(n));
    const resto = jpg.filter(n => !fach.includes(n) && !rua.includes(n));
    const conta = {};
    return [...fach.map(n => [n, 'Fachada']), ...rua.map(n => [n, 'Rua de Acesso']), ...resto.map((n, k) => [n, !fach.length && k === 0 ? 'Fachada' : 'Rua de Acesso'])]
      .slice(0, 6).map(([nome, legenda], i) => { conta[legenda] = (conta[legenda] || 0) + 1; return { ordem: i + 1, nome, legenda, descricao: String(conta[legenda]).padStart(2, '0') }; });
  }

  // simil_vistoria.json da adjudicada: novo, ou o que já existe completado. Do formulário salvo fica tudo o que ele marcou
  // (e as fotos); o laudo só preenche o que está em branco. As regras de adjudicada valem por cima dos dois.
  function montarVistoria(res, existente, { os, agora, fotos03, spec }) {
    const ex = existente && existente.dados ? existente : null;
    const dados = {}, vazio = v => v === undefined || v === null || String(v).trim() === '';
    (spec.secoes || []).forEach(sc => sc.campos.forEach(c => { if (c.padrao !== undefined && c.padrao !== 'hoje') dados[c.chave] = c.padrao; }));
    Object.assign(dados, res.dados || {});
    const mantidos = [];
    if (ex) Object.entries(ex.dados).forEach(([k, v]) => { if (!vazio(v)) { if (!vazio(dados[k]) && String(dados[k]) !== String(v) && !(k in ADJ)) mantidos.push(k); dados[k] = v; } });
    Object.entries(ADJ).forEach(([k, v]) => { if ((spec.secoes || []).some(sc => sc.campos.some(c => c.chave === k))) dados[k] = v; });
    if (vazio(dados.dataVistoria)) dados.dataVistoria = s(agora).slice(0, 10);
    const grupos = Object.keys(spec).filter(g => spec[g] && Array.isArray(spec[g].multi));
    const out = { versao: 1, atualizado_em: agora, os: (ex && ex.os) || os, tipologia: res.tipologia, variante: ex ? ex.variante || null : null, dados };
    grupos.forEach(g => { out[g] = ex && Array.isArray(ex[g]) && ex[g].length ? ex[g] : (res.grupos || {})[g] || []; });
    out.requisito_nao_atendido = ex ? !!ex.requisito_nao_atendido : false;
    out.campos_vistos = [...(spec.secoes || []).flatMap(sc => sc.campos.map(c => c.chave)), ...grupos];
    out.campos_pendentes = {};
    out.fotos = ex && Array.isArray(ex.fotos) && ex.fotos.length ? ex.fotos : fotosAdjudicada(fotos03);
    out.laudo_anterior = { arquivo: res.arquivo, data: res.data, numero: res.numero, ok: res.ok, avisos: res.avisos, gravado_em: agora, completou_formulario_de: ex ? s(ex.atualizado_em) : '' };
    return { vistoria: out, mantidos };
  }

  root.LaudoAnterior = { itensDoPdf, ler, comparar, paraFormulario, decidir, montarVistoria, fotosAdjudicada, opcao, faixaParaAnos, ADJ };
})(typeof window !== 'undefined' ? window : globalThis);
