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

  // prefere o arquivo com texto: os demais entram só pelo nome (conteúdo null), p. ex. o .txt original da convocação
  function acharArquivo(arqs, re) { const ks = Object.keys(arqs).filter(p => re.test(p)); return ks.find(p => arqs[p] != null) || ks[0]; }
  function lerJson(arqs, re) { const p = acharArquivo(arqs, re); if (!p) return null; try { return JSON.parse(arqs[p]); } catch (e) { return null; } }

  // mais de um formulário na pasta (o Drive aceita nomes iguais; no computador viram "simil_vistoria (1).json"):
  // vale o finalizado mais recente; sem finalizado, o mais recente. Mesma regra de contingencia/formulario.py (31/12/2026)
  const RE_VISTORIA = /^simil_vistoria(?: ?\(\d+\))?\.json$/;
  function escolherVistoria(lista) {              // [{ texto, em }] -> o item que vale
    const it = lista.map(o => { let d = null; try { d = JSON.parse(o.texto); } catch (e) { /* ilegível */ } return { o, d, q: (d && Date.parse(d.atualizado_em)) || Date.parse(o.em) || 0 }; });
    if (it.length > 1 && it.some(x => !x.d)) throw new Error('Há mais de um formulário de vistoria nesta pasta e um deles não abriu. Tente de novo.');
    return it.sort((a, b) => (!!b.d && !!b.d.finalizado) - (!!a.d && !!a.d.finalizado) || b.q - a.q)[0].o;
  }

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
    // fração ideal sempre em decimal: a linha em % calculada pelo leitor de documentos; sem ela (leituras antigas), o texto do documento
    const nFr = x => parseFloat(x.includes(',') ? x.replace(/\./g, '').replace(',', '.') : x);
    const terr = (md.match(/\| area_terreno_(?:condominio_)?m2 \| (\d[\d.,]*)/) || [])[1];
    const fracaoDec = t => {
      const q = t.match(/(\d[\d.,]*)\s*\/\s*(\d[\d.,]*)/);             // "1/48 do respectivo terreno", "27,90/350,00 avos"
      if (q) return nFr(q[2]) ? nFr(q[1]) / nFr(q[2]) : NaN;
      const m = t.match(/(\d[\d.,]*)\s*(%?)/); if (!m) return NaN;
      const x = nFr(m[1]), a = terr ? nFr(terr) : 0;
      if (m[2] && !(x < 1 && x / 100 * a < 3 && x * a >= 3)) return x / 100;   // "0,1950%" em 278,60 m² quer dizer 19,50%
      return x;
    };
    const lerFr = (campo, dec) => [...md.matchAll(new RegExp('\\| ' + campo + ' \\| ([^|]+) \\|[^|]*\\|\\s*([^|]*)\\|([^|\\n]*)', 'g'))]
      .map(m => ({ v: dec(m[1].trim()), conf: m[2].trim(), obs: m[3] })).filter(x => x.v > 0 && x.v < 1).sort((a, b) => (b.conf === 'alta') - (a.conf === 'alta'));
    const emPct = lerFr('fracao_ideal_pct', t => nFr(t) / 100), frs = emPct.length ? emPct : lerFr('fracao_ideal', fracaoDec);
    c._fracao = frs.length ? String(frs[0].v) : '';
    c._fracaoConferir = frs.length && /CONFIRA/.test(frs[0].obs) ? frs[0].obs.trim() : '';
    const docs = [...md.matchAll(/\n## ([^\n]+?\.pdf) — ([^\n]+)/gi)].map(m => m[1]);
    c._docs = docs;
    // área total: não vale quando é a do terreno ("perfazendo a área total de 480,00 m²" ao lado da área construída)
    const doc = md.split(/\n(?=## )/), valor = (b, campo) => { const m = b.match(new RegExp('\\| ' + campo + ' \\| ([^|]+) \\|')); return m ? m[1].trim() : ''; };
    const nArea = x => { const m = x.match(/^\d[\d.,]*/); return m ? nFr(m[0]) : NaN; };
    const ehTerreno = b => { const a = nArea(valor(b, 'area_total_m2')); return nArea(valor(b, 'area_construida_m2')) > 0 && ['area_terreno_m2', 'area_terreno_privativo_m2'].some(k => nArea(valor(b, k)) === a); };
    const comTotal = doc.find(b => valor(b, 'area_total_m2') && !ehTerreno(b));
    c._areaTotal = comTotal ? valor(comTotal, 'area_total_m2') : '';
    const constr = [...doc.filter(b => /^## .* — matricula/.test(b)), ...doc].map(b => valor(b, 'area_construida_m2').match(/^(\d[\d.,]*)\s*(?:m[s]?[2²])?$/i)).find(Boolean);
    c._areaConstruida = constr ? constr[1] : '';
    // áreas de cada documento (matrícula, IPTU, outros): servem quando o formulário e o payload da etapa 1 não trazem a área
    c._areas = doc.map(b => {
      const h = b.match(/^## ([^\n]+?\.pdf) — ([^\n]+)/i); if (!h) return null;
      const campos = {}; [...b.matchAll(/\| (area_\w+) \| ([^|]+) \|/g)].forEach(m => { if (!(m[1] in campos)) campos[m[1]] = m[2].trim(); });
      const med = b.match(/\| medidas_lados \| ([^|]+) \|/), dono = b.match(/\nÁrea do terreno é do: ([^\n]+)/);
      return { arq: h[1].trim(), tipo: h[2].trim().toLowerCase(), campos, medidas: med ? med[1].trim() : '', dono: dono ? dono[1].trim() : '' };
    }).filter(Boolean);
    return c;
  }
  function lerConvocacao(txt) {
    const c = {};
    if (!txt) return c;
    const dem = txt.match(/Demandante:\s*([^\r\n]+)/); if (dem) c.demandante = dem[1].trim();
    const at = txt.match(/Atividade:\s*([A-Z]\d{3})\s*-?\s*([^\r\n]*)/); if (at) { c.atividade = at[1]; c.atividadeDesc = at[2].trim(); }
    const en = txt.match(/Endere[çc]o\.*:\s*([^\r\n]+)/); if (en) c.endereco = en[1].trim();   // o primeiro é o do imóvel; os outros são da agência
    const pr = txt.match(/Produto\s*\.*:\s*(\d+)\s*-?\s*([^\r\n]*)/); if (pr) { c.produto = pr[1]; c.produtoDesc = pr[2].trim(); }
    return c;
  }

  // ---------- regras da etapa 3 dos agentes (porte fiel de simil/etapa3.py) ----------
  const TETO_FUNDAMENTACAO = 'Grau II';
  const ARBITRIO = 15.0;
  const TXT_A = 'Relação Geral: Comprovante de vistoria';
  const TXT_C = 'Vistoria realizada na presença {trat} {nome} no dia {data}, iniciada às {ini} e finalizada às {fim}';
  const TXT_D = 'A cópia apresentada da certidão de matrícula do imóvel foi emitida em {data} e, se no decorrer do processo de ' +
    'contratação da operação for solicitada cópia atualizada desse documento e constado novos registros/averbações, ' +
    'deverá ser solicitada nova análise técnica, podendo requerer nova demanda de avaliação.';
  const TXT_E = 'Após análise do mercado em que o avaliando se insere, verificamos que imóveis assemelhados, quando ofertados, ' +
    'usualmente não apresentam margem de negociação superior a {n}% em relação ao preço anunciado. Assim, adotamos como ' +
    'valor de avaliação o montante apurado pela estimativa central do modelo.';
  const TXT_F = 'Aplicado fator de desconto de {n}% no valor aferido pela estimativa central no modelo adotado para o imóvel, ' +
    'arredondado em até 1% conforme NBR 14653, de modo a {motivo}.';
  const MOTIVO_F = 'refletir distorções de preço entre imóveis de oferta e transação, uma vez que os dados utilizados na presente ' +
    'peça técnica são oriundos de ofertas';
  const TXT_F_ACR = 'Aplicado fator de acréscimo de {n}% no valor aferido pela estimativa central no modelo adotado para o imóvel, ' +
    'arredondado em até 1% conforme NBR 14653, de modo a {motivo}.';
  const TXT_G = 'Aplicado fator de desconto de {n}% na captação dos dados amostrais utilizados no modelo adotado para o imóvel, ' +
    'arredondado conforme NBR 14653, de modo a refletir distorções de preço entre imóveis de oferta e transação, uma vez ' +
    'que os dados utilizados na presente peça técnica são oriundos de ofertas.';
  const MARGEM_FIXA = 1, LIMITE_SEM_DESCONTO = 1, CAPTACAO_FIXA = -5;
  const TXT_H = 'Imóvel caracterizado de acordo com laudos anteriores, imagens de satélite e internet e documentação apresentada. ' +
    'Contrato Administração: {contrato}';
  const PRODUTOS_ADJUDICADOS = ['0174', '0015'];
  const fmt = (t, o) => t.replace(/\{(\w+)\}/g, (m, k) => o[k]);

  const CP1252 = (() => { const m = {}; for (let i = 160; i < 256; i++) m[i] = String.fromCharCode(i); Object.assign(m, { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ', 159: 'Ÿ' }); return m; })();

  function rtfParaTexto(src) {
    const pular = /^\{\\(\*|(fonttbl|colortbl|stylesheet|info|pict|revtbl|pn)\b)/;
    const out = []; const n = src.length; let i = 0;
    const fecha = j => { let d = 0; while (j < n) { const c = src[j]; if (c === '\\') { j += 2; continue; } if (c === '{') d++; else if (c === '}') { d--; if (!d) return j + 1; } j++; } return n; };
    while (i < n) {
      const c = src[i];
      if (c === '{') { i = pular.test(src.slice(i, i + 20)) ? fecha(i) : i + 1; continue; }
      if (c === '}' || c === '\r' || c === '\n') { i++; continue; }
      if (c !== '\\') { out.push(c); i++; continue; }
      const nx = src[i + 1] || '';
      if (nx && '\\{}'.includes(nx)) { out.push(nx); i += 2; continue; }
      if (nx === "'") { const b = parseInt(src.substr(i + 2, 2), 16); out.push(CP1252[b] || String.fromCharCode(b)); i += 4; continue; }
      if (nx === '~') { out.push(' '); i += 2; continue; }
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i, i + 40));
      if (!m) { i += 2; continue; }
      i += m[0].length;
      const w = m[1];
      if (w === 'par' || w === 'line' || w === 'row' || w === 'cell') out.push('\n');
      else if (w === 'tab') out.push('\t');
      else if (w === 'u') { const v = parseInt(m[2], 10); out.push(String.fromCharCode(v < 0 ? v + 65536 : v)); while (src[i] === '\r' || src[i] === '\n') i++; i += src[i] === '\\' && src[i + 1] === "'" ? 4 : 1; } // caractere substituto: \'xx conta como um só
    }
    return out.join('');
  }
  const nrm = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  function numBr(v) { const t = String(v ?? '').trim().replace(/−/g, '-').replace(/–/g, '-').replace(/\./g, '').replace(',', '.'); if (!/^-?\d+(\.\d+)?$/.test(t)) return null; return parseFloat(t); }
  // área lida de um documento: "11.072,56m²", "0023579", "99.30m²". Sem como saber milhar ou decimal ("14.475.670", "1.017"): NaN
  function areaNum(t) {
    const m = s(t).match(/^\s*(\d[\d.,]*)/); if (!m) return NaN;
    let x = m[1].replace(/[.,]+$/, '');
    if (x.includes(',')) x = x.replace(/\./g, '').replace(',', '.');
    else if ((x.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(x)) return NaN;
    const n = parseFloat(x); return n > 0 ? n : NaN;
  }
  // área do terreno pelas medidas da matrícula (Daniel, 20/12/2026: calcular e avisar). Só quadriláteros: frente, fundos e os dois lados.
  // Retângulo: frente x lado (exata). Lados diferentes: média dos opostos (aproximada). Curvas, segmentos e polígonos: não calcula.
  function areaPelasMedidas(texto) {
    // os trechos entre parênteses detalham segmentos de um lado já totalizado: saem da conta
    let t = s(texto).replace(/uso exclusivo[\s\S]*$/i, '').replace(/\([^)]*\)/g, ' ');
    if (!t || /pol[ií]gono|per[ií]metro|\bponto/i.test(t)) return null;
    const re = /(\d+(?:[.,]\d+)?)\s*(?:m|ms|metros)\b(?![²2])/gi, toks = [];
    let m; while ((m = re.exec(t))) toks.push({ v: areaNum(m[1]), ini: m.index, fim: re.lastIndex });
    if (toks.length < 2 || toks.length > 4) return null;
    const L = {}, por = (k, v) => { if (L[k] != null && L[k] !== v) L.erro = true; L[k] = v; };
    toks.forEach((k, i) => {
      const depois = t.slice(k.fim, i + 1 < toks.length ? toks[i + 1].ini : t.length).split(/[;,:]|\.\s/)[0].toLowerCase();
      const antes = t.slice(i ? toks[i - 1].fim : 0, k.ini).split(/[;]/).pop().toLowerCase();
      const lado = w => /frente e (de )?fundos/.test(w) ? 'ff' : /ambos/.test(w) ? 'ld' : /direit/.test(w) ? 'dir' : /esquerd/.test(w) ? 'esq' : /fundo/.test(w) ? 'fun' : /frente|largura/.test(w) ? 'fre' : '';
      const q = lado(depois) || lado(antes);
      if (q === 'ff') { por('fre', k.v); por('fun', k.v); } else if (q === 'ld') { por('dir', k.v); por('esq', k.v); } else if (q) por(q, k.v); else L.erro = true;
    });
    if (/igual largura nos fundos/i.test(t) && L.fre && L.fun == null) L.fun = L.fre;
    if (L.erro || !['fre', 'fun', 'dir', 'esq'].every(k => L[k] > 0)) return null;
    const exata = L.fre === L.fun && L.dir === L.esq && !/curva|segment|quebrada|mista/i.test(t);
    const v = Math.round((L.fre + L.fun) / 2 * (L.dir + L.esq) / 2 * 100) / 100;
    const f = x => fmtBR(x);
    return { v, exata, conta: exata ? `calculada a partir das medidas constantes na matrícula (${f(L.fre)} m x ${f(L.dir)} m)` : `estimada a partir das medidas constantes na matrícula (frente ${f(L.fre)} m, fundos ${f(L.fun)} m, laterais ${f(L.dir)} m e ${f(L.esq)} m)` };
  }
  function br(x, casas = 2) {
    const neg = x < 0; const [i, d] = Math.abs(x).toFixed(casas).split('.');
    return (neg ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (casas ? ',' + d : '');
  }
  const roundPy = q => { const f = Math.floor(q); const r = q - f; if (Math.abs(r - 0.5) < 1e-12) return f % 2 === 0 ? f : f + 1; return Math.round(q); };

  function lerResumo(texto) {
    const r = { dados_projecao: [], dados_texto: [], unit: {}, total: {}, predT: {}, predU: {}, arbU: {}, conf: null, estimador: '', modelo: '' };
    let sec = '', fimProj = false, proxModelo = false;
    for (const bruta of texto.split('\n')) {
      const l = bruta.replace(/\t/g, ' ').replace(/^[^\p{L}\p{N}_(]+/u, '').trim();
      const nl = nrm(l);
      if (!l) { if (sec === 'dados' && r.dados_projecao.length) fimProj = true; continue; }
      if (nl.startsWith('relatorio estatistico')) break;
      if (proxModelo) { r.modelo = l; proxModelo = false; continue; }
      if (nl.startsWith('modelo:')) { proxModelo = true; continue; }
      const eq = l.indexOf('=');
      if (eq < 0) {
        if (/^valores d[aeo]s? /.test(nl) && r.conf === null) { r.estimador = l; const c = l.match(/(\d+)\s*%/); r.conf = c ? parseInt(c[1], 10) : null; sec = ''; }
        else if (nl.startsWith('dados para')) sec = 'dados';
        else if (nl.startsWith('valor unit')) sec = 'unit';
        else if (nl.startsWith('valor total')) sec = 'total';
        else if (nl.startsWith('intervalo predi')) sec = 'pred';
        else if (nl.startsWith('campo de arb')) sec = 'arb';
        continue;
      }
      const lab = l.slice(0, eq).trim(), val = l.slice(eq + 1).trim(), nlab = nrm(lab);
      const pct = /\(\s*[\d,.]+\s*%\s*\)/.test(lab);
      const k = nlab.includes('min') ? 'min' : nlab.includes('med') ? 'med' : nlab.includes('max') ? 'max' : null;
      if (sec === 'dados') (fimProj ? r.dados_texto : r.dados_projecao).push([lab, val]);
      else if (k && sec === 'unit') r.unit[k] = numBr(val);
      else if (k && sec === 'total') r.total[k] = numBr(val);
      else if (k && sec === 'pred') (pct ? r.predU : r.predT)[k] = numBr(val);
      else if (k && sec === 'arb') r.arbU[k] = numBr(val);
    }
    r.ok = r.unit.med != null && r.total.med != null;
    if (r.ok) {
      const a = r.total.med / r.unit.med; r.area_calc = a;
      const areas = r.dados_projecao.filter(([lab, v]) => nrm(lab).includes('area') && numBr(v)).map(([lab, v]) => [lab, numBr(v)]);
      const hit = areas.filter(x => Math.abs(x[1] - a) <= Math.max(0.01, a * 0.005));
      r.area = hit.length ? { rotulo: hit[0][0], valor: hit[0][1] } : null;
    }
    return r;
  }

  function lerRelatorio(texto) {
    const linhas = texto.split('\n').map(l => l.trim().replace(/^\d+\)\s*/, ''));
    const r = { equacao: null, pontos: null, precisao_relatorio: null };
    for (let i = 0; i < linhas.length; i++) if (nrm(linhas[i]).startsWith('equacao de regressao')) { r.equacao = linhas.slice(i + 1, i + 12).find(x => x) || null; break; }
    r.funcoes = {};
    linhas.forEach((l, i) => { const m = nrm(l).match(/^funcao estimativa\s*(?:\((\w+)\))?\s*:?$/); if (!m) return; const k = m[1] || 'unica'; const f = linhas.slice(i + 1, i + 12).find(x => x); if (f && !(k in r.funcoes)) r.funcoes[k] = f; });
    // dependente inversa: o SisDEA junta as duas num título só ("EQUAÇÃO DE REGRESSÃO / FUNÇÃO ESTIMATIVA (moda, mediana e média)")
    if (r.equacao && !Object.keys(r.funcoes).length && linhas.some(l => /^equacao de regressao\s*\/\s*funcao estimativa/.test(nrm(l)))) r.funcoes.unica = r.equacao;
    try {
      const i0 = linhas.findIndex(l => nrm(l).startsWith('tabela de fundamentacao'));
      if (i0 < 0) throw 0;
      let i1 = -1; for (let i = i0; i < Math.min(i0 + 20, linhas.length); i++) if (nrm(linhas[i]).startsWith('pontos obtidos')) { i1 = i; break; }
      if (i1 < 0) throw 0;
      const cel = linhas.slice(i1 + 1, i1 + 200).filter(x => x);
      const pts = []; let j = 0;
      for (let item = 1; item <= 6; item++) {
        j = cel.indexOf(String(item), j); if (j < 0) throw 0;
        const p = (cel[j + 5] ?? '').trim(); pts.push(['1', '2', '3'].includes(p) ? parseInt(p, 10) : null); j += 6;
      }
      r.pontos = pts.every(Boolean) ? pts : null;
    } catch (e) { /* tabela não lida */ }
    for (let i = 0; i < linhas.length; i++) if (nrm(linhas[i]) === 'grau de precisao') { r.precisao_relatorio = linhas.slice(i + 1, i + 40).find(x => ['I', 'II', 'III'].includes(x)) || null; break; }
    return r;
  }

  function grauFundamentacao(pontos, teto = TETO_FUNDAMENTACAO) {
    if (!pontos || pontos.length !== 6) return null;
    const soma = pontos.reduce((a, b) => a + b, 0), chave = [1, 3, 4, 5].map(i => pontos[i]), outros = [0, 2].map(i => pontos[i]);
    let g;
    if (soma >= 16 && Math.min(...chave) === 3 && Math.min(...outros) >= 2) g = 'Grau III';
    else if (soma >= 10 && Math.min(...chave) >= 2 && Math.min(...outros) >= 1) g = 'Grau II';
    else if (Math.min(...pontos) >= 1) g = 'Grau I';
    else g = 'Não Classificável';
    const ordem = ['Não Classificável', 'Grau I', 'Grau II', 'Grau III'];
    return ordem[Math.min(ordem.indexOf(g), ordem.indexOf(teto))];
  }
  function grauPrecisao(res) {
    const u = res.unit; if (u.min == null || u.max == null) return [null, null];
    const amp = (u.max - u.min) / u.med * 100;
    return [amp <= 30 ? 'Grau III' : amp <= 40 ? 'Grau II' : amp <= 50 ? 'Grau I' : 'Não Classificável', amp];
  }
  function cheio(v, modo, lo, hi, passos = [1000, 100]) {
    for (const st of passos) {
      const q = v / st;
      const cands = modo === 'up' ? [Math.ceil(q - 1e-9)] : modo === 'down' ? [Math.floor(q + 1e-9)] : [roundPy(q), Math.ceil(q - 1e-9), Math.floor(q + 1e-9)];
      for (const c of cands.map(k => k * st)) if (Math.abs(c - v) / v <= 0.01 && (lo == null || (lo <= c && c <= hi))) return c;
    }
    return v;
  }
  function fixos(dec) {
    const d = Object.assign({}, dec || {}); const tipo = String(d.desconto || '').toLowerCase();
    if (tipo === 'nenhum') d.margem = MARGEM_FIXA; else if (tipo === 'captacao') d.percentual = CAPTACAO_FIXA;
    return d;
  }
  function estimativas(res, va) {
    const t = res.total; if (t.min == null || t.max == null || !va) return null;
    const med = t.med, lo = med * (1 - ARBITRIO / 100), hi = med * (1 + ARBITRIO / 100);
    const abaixo = med - Math.max(t.min, lo), acima = Math.min(t.max, hi) - med;
    const mn = Math.max(va - abaixo, lo), mx = Math.min(va + acima, hi);
    return { min: cheio(mn, 'up', lo - .01, va), max: cheio(mx, 'down', va, hi + .01), min_exato: mn, max_exato: mx, variacao: (va / med - 1) * 100 };
  }
  function admissivel(res, p = ARBITRIO) {
    const t = res.total, f = p / 100, lo = t.med * (1 - f), hi = t.med * (1 + f);
    return { vazio: false, min: lo, max: hi, min_cheio: cheio(lo, 'up', lo, hi), max_cheio: cheio(hi, 'down', lo, hi) };
  }
  const _U = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const _D = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const _C = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  function ate999(n) {
    if (n === 100) return 'cem';
    const c = Math.floor(n / 100), r = n % 100, d = Math.floor(r / 10), u = r % 10;
    const partes = c ? [_C[c]] : [];
    if (r) partes.push(r < 20 ? _U[r] : _D[d] + (u ? ' e ' + _U[u] : ''));
    return partes.join(' e ');
  }
  function extenso(valor) {
    const tot = Math.round(valor * 100), reais = Math.floor(tot / 100), cent = tot % 100;
    const grupos = []; let n = reais; while (n) { grupos.push(n % 1000); n = Math.floor(n / 1000); }
    const nomes = [['', ''], ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões']];
    const partes = [];
    for (let i = grupos.length - 1; i >= 0; i--) { const g = grupos[i]; if (g) partes.push([i === 1 && g === 1 ? 'mil' : (ate999(g) + ' ' + nomes[i][g === 1 ? 0 : 1]).trim(), g]); }
    let t = '';
    partes.forEach(([txt, g], k) => { if (k) t += (k === partes.length - 1 && (g < 100 || g % 100 === 0)) ? ' e ' : ', '; t += txt; });
    if (reais) t += reais % 1000000 === 0 ? ' de reais' : reais === 1 ? ' real' : ' reais';
    if (cent) t += (reais ? ' e ' : '') + ate999(cent) + (cent === 1 ? ' centavo' : ' centavos');
    return (t || 'zero reais').toUpperCase();
  }
  function dataPy(v) {
    const t = String(v ?? '').trim().slice(0, 10);
    let m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
    m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    return null;
  }
  const ddmmaaaa = d => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  const isoData = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  // simil/modelos/preenchimento.adjudicado
  // Dígito verificador do Contrato Administração: módulo 11, pesos 2 a 9 da direita para a esquerda.
  function dvContrato(n) {
    let t = 0;
    for (let i = 0; i < n.length; i++) t += Number(n[n.length - 1 - i]) * (2 + i % 8);
    const r = 11 - t % 11;
    return r > 9 ? 0 : r;
  }

  // Contrato Administração (adjudicado): siopi_dados.json / decisão; senão o nome dos documentos baixados do SIOPI (02)
  // e o texto da conferência. No produto 0174 o nome começa com os 12 dígitos do contrato ("<12>_Matricula_...pdf");
  // no 0015 o PDF da matrícula se chama contrato + dígito verificador ("<13>.pdf"). O número do texto só vale com o
  // dígito verificador certo, e o nome do arquivo manda: a matrícula pode citar outro contrato.
  // Devolve [contrato, origem]; origem vazia = veio do SIOPI/decisão.
  function contratoAdm(arqs, dec) {
    const sio = lerJson(arqs, /^siopi_dados\.json$/) || {};
    const direto = s(sio.contrato_administracao || (dec || {}).contrato);
    if (direto) return [direto, ''];
    const doTexto = [...s(arqs['simil_conferencia.md']).matchAll(/contrato\s+(?:de\s+financiamento\s+)?(?:imobili[áa]rio\s+)?(?:n[º°o]\.?\s*)?(\d{12})-(\d)(?!\d)/gi)]
      .filter(m => dvContrato(m[1]) === Number(m[2])).map(m => m[1]);
    const doNome = [];
    Object.keys(arqs).forEach(k => {
      const m = k.match(/^02[^/]*\/(?:(\d{12})_[A-Za-zÀ-ú]|(\d{12})(\d)(?=[_ .(])[^/]*\.pdf$)/i);
      if (m && (m[1] || dvContrato(m[2]) === Number(m[3]))) doNome.push(m[1] || m[2]);
    });
    const unico = l => new Set(l).size === 1 ? l[0] : '';
    const nome = unico(doNome), n = nome || (doNome.length ? '' : unico(doTexto));
    if (!n) return ['', ''];
    return [n + '-' + dvContrato(n), nome ? 'do nome dos documentos do SIOPI' + (doTexto.includes(n) ? ' e da conferência' : '') : 'da conferência'];
  }

  function adjudicado(arqs, V, cfg) {
    const pc = Object.keys(arqs).filter(p => /^01[^/]*\/[^/]+\.txt$/i.test(p) && arqs[p]).sort()[0];
    let produto = '';
    if (pc && arqs[pc]) { const m = arqs[pc].match(/Produto[ .]*:\s*([^\r\n]+)/); produto = m ? m[1].replace(/\s+/g, ' ').trim() : ''; }
    if (PRODUTOS_ADJUDICADOS.some(x => produto.startsWith(x)) || nrm(produto).includes('adjudicad')) return ['sim', 'produto ' + produto + ' na convocação'];
    const marcas = [String((V.dados || {}).tipoVistoria || ''), String(cfg.tipoVistoriaOS || '')];
    Object.keys(arqs).filter(p => /^(simil_pedido[^/]*|simil_status|simil_auto)\.json$/.test(p)).forEach(p => { try { marcas.push(String(JSON.parse(arqs[p]).tipo_vistoria || '')); } catch (e) { } });
    if (marcas.some(x => nrm(x).startsWith('adjudicad'))) return ['sim', "tipo de vistoria 'adjudicada' registrado na OS"];
    if (produto) return ['nao', 'produto ' + produto];
    return ['indefinido', 'a convocação não traz o produto'];
  }

  // pedido do Daniel (15/12/2026): a ficha calcula "Valor produto" = área x valor unitário e mostra em R$ com 2 casas;
  // com o unitário arredondado a 2 casas o produto quase nunca bate com o valor de avaliação. O campo aceita mais casas
  // decimais: usa o menor número de casas (2 a 10) com que área x unitário, formatado como a ficha formata, dá o valor.
  function unitarioExato(valor, area) {
    const fmt = x => Number(x || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const alvo = fmt(valor), base = valor / area;
    for (let d = 2; d <= 10; d++) {
      const u = Number(base.toFixed(d));
      if (fmt(+area * u) === alvo) return u;
    }
    return Number(base.toFixed(10));
  }

  // simil/etapa3.montar (só os campos; anexos não entram na ficha)
  function etapa3(arqs, V, pay1, dec, cfg) {
    const dados = V.dados || {};
    const conferir = [], campos = {}, info = {};
    const resP = acharArquivo(arqs, /^04[^/]*\/[^/]*esumo[^/]*\.rtf$/i);
    if (!resP || !arqs[resP]) {
      conferir.push('Resumo do SisDEA (Resumo.rtf) não encontrado em "04 - Produtos": valores, mínimo/máximo, precisão e informações complementares NÃO foram preenchidos (tudo sai do SisDEA).');
      return { campos, conferir, info, semResumo: true };
    }
    const res = lerResumo(rtfParaTexto(arqs[resP]));
    if (!res.ok) { conferir.push('O Resumo do SisDEA não tem os valores médios (unitário e total): confira o arquivo.'); return { campos, conferir, info, semResumo: true }; }
    const relNome = Object.keys(arqs).map(p => (p.match(/^04[^/]*\/Relat[^/_]*_([^/]+)\.rtf$/i) || [])[1]).find(Boolean);
    const nomeOs = s(cfg.pastaOs) || s(relNome);
    const relCands = Object.keys(arqs).filter(p => /^04[^/]*\/Relat[^/]*\.rtf$/i.test(p) && arqs[p]);
    const relP = relCands.find(p => nomeOs && p.includes(nomeOs)) || relCands[0];
    const rel = relP ? lerRelatorio(rtfParaTexto(arqs[relP])) : {};
    if (!relP) conferir.push('Relatório do SisDEA (.rtf) não encontrado: sem equação e sem fundamentação');
    if (res.modelo && nomeOs && !res.modelo.includes(nomeOs.split('-')[0])) conferir.push(`o Resumo é do modelo '${res.modelo}', que não parece ser desta OS (${nomeOs.slice(0, 5)})`);
    info.resumo = res;
    const area = res.area ? res.area.valor : Math.round(res.area_calc * 100) / 100;
    if (!res.area) conferir.push(`área: nenhuma variável de área do Resumo bate com total/unitário; usada a área calculada ${br(area)} m²`);
    const adm = admissivel(res); info.admissivel = adm;
    const med = res.total.med;
    const tipoDesc = String(dec.desconto || '').toLowerCase() || null;
    dec = fixos(dec);
    const pc = dec.percentual;
    let valor = dec.valor;
    if (valor == null && tipoDesc === 'nenhum' && pc) {
      valor = cheio(med * (1 + parseFloat(pc) / 100), 'near', adm.min, adm.max);
      if (Math.abs(parseFloat(pc)) > LIMITE_SEM_DESCONTO + 1e-9) conferir.push(`sem desconto com ajuste de ${br(parseFloat(pc), 1)}%: o limite é ±${LIMITE_SEM_DESCONTO}%`);
    } else if (valor == null && (tipoDesc === 'nenhum' || tipoDesc === 'captacao')) valor = cheio(med, 'near', adm.min, adm.max);
    else if (valor == null && tipoDesc === 'central' && pc != null) valor = cheio(med * (1 + parseFloat(pc) / 100), 'near', adm.min, adm.max);
    campos.area = area;
    if (valor != null) {
      valor = parseFloat(valor);
      if (!(adm.min - 0.5 <= valor && valor <= adm.max + 0.5)) conferir.push(`valor adotado R$ ${br(valor)} FORA do intervalo admissível (R$ ${br(adm.min)} a R$ ${br(adm.max)})`);
      campos.rsm2 = unitarioExato(valor, area);
      campos.valor = valor;
      campos.extenso = extenso(valor);
    } else conferir.push(`valor de avaliação NÃO preenchido: a decisão de desconto é sua (estimativa central R$ ${br(med)}; admissível R$ ${br(adm.min_cheio)} a R$ ${br(adm.max_cheio)})`);
    const lim = valor != null ? estimativas(res, valor) : null;
    if (lim) {
      info.estimativas = lim;
      [['minimo', 'mínimo', 'min'], ['maximo', 'máximo', 'max']].forEach(([k, rot, kk]) => {
        const g = dec[k]; if (g != null && Math.abs(parseFloat(g) - lim[kk]) > 0.5) conferir.push(`${rot} gravado na decisão (R$ ${br(parseFloat(g))}) difere do recalculado (R$ ${br(lim[kk])})`);
      });
      campos.minimo = lim.min; campos.maximo = lim.max;
    } else if (valor != null) conferir.push('o Resumo não tem as estimativas inferior/superior do valor total: mínimo/máximo não preenchidos');
    else conferir.push('mínimo/máximo NÃO preenchidos: dependem da decisão de valor (mesma variação do valor adotado)');
    const [gp, amp] = grauPrecisao(res); info.precisao = gp; info.amplitude = amp;
    if (gp) {
      campos.precisao = gp;
      if (rel.precisao_relatorio && gp !== 'Grau ' + rel.precisao_relatorio) conferir.push(`precisão: Resumo dá ${gp} (amplitude ${br(amp, 1)}%), o Relatório mostra Grau ${rel.precisao_relatorio}`);
    } else conferir.push('grau de precisão não calculado (o Resumo não tem mínimo/máximo do unitário)');
    const gf = grauFundamentacao(rel.pontos); info.pontos = rel.pontos; info.fundamentacao = gf;
    if (gf) campos.fundamentacao = gf; else conferir.push('grau de fundamentação não calculado (tabela de fundamentação não lida no Relatório)');
    // regra do Daniel (12/12/2026): dependente em ln -> função estimativa pela mediana; inversa -> função estimativa;
    // forma direta -> equação de regressão
    if (rel.equacao) {
      const lhs = nrm(rel.equacao.split('=')[0]).replace(/\s+/g, '');
      const fn = rel.funcoes || {};
      if (/^ln\(/.test(lhs)) { if (fn.mediana) campos.equacao = fn.mediana; else conferir.push('dependente em ln: função estimativa (mediana) não encontrada no Relatório'); }
      else if (/^1\//.test(lhs)) { const f = fn.unica || fn.mediana; if (f) campos.equacao = f; else conferir.push('dependente inversa: função estimativa não encontrada no Relatório'); }
      else if (!/[\^²√]|raiz|sqrt|exp|ln|log/.test(lhs)) campos.equacao = rel.equacao;
      else conferir.push('transformação da variável dependente não reconhecida (' + rel.equacao.split('=')[0].trim() + '): equação não preenchida');
      info.transformacao = lhs;
    } else if (relP) conferir.push('equação de regressão não encontrada no Relatório');
    // informações complementares
    const [adjS, adjMotivo] = adjudicado(arqs, V, cfg); const adj = adjS === 'sim'; info.adjudicado = [adj, adjMotivo];
    const blocos = [];
    const comprovante = acharArquivo(arqs, /^04[^/]*\/[^/]*omprovante[^/]*\.pdf$/i);
    // TXT_A (Relação Geral) vai para o campo Documentos da ficha, como o Daniel preencheu à mão
    // campos "Outros" -> "<campo> : Não atestado": entra depois, em naoAtestados(), com os rótulos da ficha
    if (res.dados_projecao.length) blocos.push('Dados para a projeção de valores:\n\n' + res.dados_projecao.map(([l, v]) => `${l} = ${v}`).join('\n'));
    if (adj) {
      const [contrato, origem] = contratoAdm(arqs, dec);
      if (contrato && origem) conferir.push('Contrato Administração ' + contrato + ': lido ' + origem + ', confira o número');
      if (contrato) { campos.contrato = contrato; blocos.push(fmt(TXT_H, { contrato })); }   // vai também para "Número do contrato" no cabeçalho
      else { blocos.push(fmt(TXT_H, { contrato: '' }).replace(/[: ]+$/, '') + ':'); conferir.push('adjudicado sem o número do Contrato Administração (o SIOPI não trouxe): complete o texto'); }
    } else {
      const nome = s(dados.acompanhante), ini = s(dados.horaInicio), fim = s(dados.horaFim), dv = dataPy(dados.dataVistoria);
      if (nome && ini && fim && dv) {
        const trat = { 'sr.': 'do Sr.', 'sra.': 'da Sra.' }[nrm(dados.acompanhanteTratamento || '')] || 'do (a) Sr. (a)';
        blocos.push(fmt(TXT_C, { trat, nome, data: ddmmaaaa(dv), ini, fim }));
      } else {
        const falta = [['acompanhante', nome], ['hora de início', ini], ['hora de término', fim], ['data', dv]].filter(([, v]) => !v).map(([r]) => r);
        const trat = { 'sr.': 'do Sr.', 'sra.': 'da Sra.' }[nrm(dados.acompanhanteTratamento || '')] || 'do Sr.';
        blocos.push(fmt(TXT_C, { trat, nome: nome || 'XXXXX', data: dv ? ddmmaaaa(dv) : 'XX/XX/XXXX', ini: ini || 'xx:xx', fim: fim || 'xx:xx' }));
        conferir.push('texto da vistoria acompanhada com marcadores (XXXXX / xx:xx): falta no formulário ' + falta.join(', '));
      }
    }
    const ref = campo1(pay1, 'referenciaMatricula');
    // regra do Daniel (12/12/2026): conta da emissão da certidão até a data de elaboração do laudo (hoje)
    const emis = dataPy(ref), base = cfg.dataLaudo ? dataPy(cfg.dataLaudo) : new Date();
    if (emis && (base - emis) / 864e5 > 30) blocos.push(fmt(TXT_D, { data: ddmmaaaa(emis) }));
    else if (!emis) conferir.push('data de emissão da matrícula desconhecida: confira se cabe o texto de matrícula com mais de 30 dias');
    const n = tipoDesc === 'nenhum' ? dec.margem : pc;
    const nTxt = n != null ? (Number.isInteger(parseFloat(n)) ? br(Math.abs(parseFloat(n)), 0) : br(Math.abs(parseFloat(n)), 1)) : null;
    if (tipoDesc === 'nenhum' && nTxt) blocos.push(fmt(TXT_E, { n: nTxt }));
    else if (tipoDesc === 'central' && nTxt && parseFloat(pc) > 0) {
      if (dec.motivo) blocos.push(fmt(TXT_F_ACR, { n: nTxt, motivo: dec.motivo })); else conferir.push('acréscimo no valor central sem motivo: texto do acréscimo não incluído');
    } else if (tipoDesc === 'central' && nTxt) blocos.push(fmt(TXT_F, { n: nTxt, motivo: dec.motivo || MOTIVO_F }));
    else if (tipoDesc === 'captacao' && nTxt) {
      if (parseFloat(pc) > 0) conferir.push('percentual da captação positivo: na captação o ajuste é desconto (use negativo)');
      blocos.push(fmt(TXT_G, { n: nTxt }));
    } else if (tipoDesc) conferir.push(`desconto '${tipoDesc}' sem percentual${tipoDesc === 'nenhum' ? ' de margem' : ''}: texto do desconto não incluído`);
    campos.informacoes = blocos.join('\n\n');
    info.blocos = blocos;
    if (campos.equacao) campos.equacao = campos.equacao.replace(/\s+/g, ' ').trim();
    return { campos, conferir, info, adj };
  }
  // Relação de documentos, na forma que o Daniel preenche (S1512, 12/12/2026)
  function documentosLaudo(arqs) {
    const tem = re => Object.keys(arqs).some(p => re.test(p));
    const l = [];
    if (tem(/^04[^/]*\/Relat[^/]*\.(pdf|rtf)$/i)) l.push('Relatório estatístico');
    if (tem(/^04[^/]*\/[^/]*\.sda$/i)) l.push('Modelo em formato .sda');
    l.push('Autoretrato(Selfie)');
    if (tem(/^04[^/]*\/[^/]*omprovante[^/]*\.pdf$/i)) l.push('Comprovante de vistoria');
    return l.join('\n');
  }
  const campo1 = (pay1, id) => { const c = ((pay1 || {}).campos || []).find(x => x.id === id); return c ? s(c.valor) : ''; };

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
  const COMODOS_UNID = [['quartos', 'Quarto(s)'], ['salas', 'Sala(s)'], ['cozinhas', 'Cozinha(s)'], ['banheirosSuite', 'Banheiro(s) Privativo(s)'], ['banheirosSociais', 'Banheiro(s) Social(ais)'], ['lavabos', 'Lavabo(s)'], ['areasServico', 'Área(s) de Serviço'], ['varandas', 'Sacada(s)/Varanda(s)'],
    ['areaServicoDescoberta', 'Área(s) de Serviço Descoberta(s)'], ['banheiroEmpregada', 'Banheiro(s) Privativo(s) de Empregada'], ['banheiroServico', 'Banheiro(s) de Serviço'],
    ['closet', 'Closet(s)'], ['copa', 'Copa(s)'], ['copaCozinhaConjugada', 'Copa(s)/Cozinha(s) Conjugada(s)'], ['cozinhaAServicoConjugada', 'Cozinha(s)/Área(s) de Serviço Conjugada(s)'],
    ['cozinhaAmericana', 'Cozinha(s) Americana(s)'], ['despensaDeposito', 'Despensa(s)/Depósito(s)'], ['escritorio', 'Escritório(s)/Gabinete(s)'], ['hall', 'Hall(s)/Circulação'],
    ['mezanino', 'Mezanino(s)'], ['quartoEmpregada', 'Quarto(s) de Empregada'], ['terraco', 'Terraço(s)']];
  const COMODOS_LAI = [['quartos', 'dvQuarto'], ['salas', 'dvSala'], ['cozinhas', 'dvCozinha'], ['banheirosSuite', 'dvBanhPriv'], ['banheirosSociais', 'dvBanhSocial'], ['lavabos', 'dvLavabo'], ['areasServico', 'dvAreaServ'], ['varandas', 'dvSacada'],
    ['areaServicoDescoberta', 'dvAreaServDesc'], ['banheiroEmpregada', 'dvBanhEmpreg'], ['banheiroServico', 'dvBanhServ'], ['closet', 'dvCloset'], ['copa', 'dvCopa'], ['copaCozinhaConjugada', 'dvCopaCoz'], ['cozinhaAServicoConjugada', 'dvCozAServ'],
    ['cozinhaAmericana', 'dvCozAmer'], ['despensaDeposito', 'dvDespensa'], ['escritorio', 'dvEscritorio'], ['hall', 'dvHall'], ['mezanino', 'dvMezanino'], ['quartoEmpregada', 'dvQuartoEmpreg'], ['terraco', 'dvTerraco']];

  // ---------- coordenadas pelas fotos (porte de modelos/preenchimento.gps_fotos dos agentes) ----------
  function gpsDoJpeg(buf) {
    try {
      const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer);
      if (v.getUint16(0) !== 0xFFD8) return null;
      let p = 2;
      while (p + 4 < v.byteLength) {
        const mk = v.getUint16(p), len = v.getUint16(p + 2);
        if (mk === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) {
          const t = p + 10, le = v.getUint16(t) === 0x4949;
          const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
          const ifd = (o, tag) => { const n = u16(o); for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; if (u16(e) === tag) return e; } return -1; };
          const e0 = ifd(u32(4), 0x8825); if (e0 < 0) return null;
          const g = u32(e0 + 8);
          const asc = tag => { const e = ifd(g, tag); return e < 0 ? '' : String.fromCharCode(v.getUint8(t + e + 8)); };
          const rat3 = tag => { const e = ifd(g, tag); if (e < 0) return null; const o = u32(e + 8); const r = k => u32(o + k * 8) / u32(o + k * 8 + 4); return [r(0), r(1), r(2)]; };
          const la = rat3(2), lo = rat3(4); if (!la || !lo) return null;
          const grau = (x, ref) => { const d = x[0] + x[1] / 60 + x[2] / 3600; return /[SW]/i.test(ref) ? -d : d; };
          return [grau(la, asc(1)), grau(lo, asc(3))];
        }
        if ((mk & 0xFF00) !== 0xFF00) break;
        p += 2 + len;
      }
    } catch (e) { /* foto ilegível não impede as demais */ }
    return null;
  }
  const ESPALHAMENTO_MAX_M = 120;
  function coordenadas(pontos) {
    pontos = (pontos || []).filter(p => p && -35 < p[0] && p[0] < 6 && -75 < p[1] && p[1] < -30);
    if (!pontos.length) return null;
    const med = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
    const m = (a, b) => Math.hypot((a[0] - b[0]) * 111000, (a[1] - b[1]) * 111000 * Math.cos(a[0] * Math.PI / 180));
    const ponto = ps => {
      const c = [med(ps.map(p => p[0])), med(ps.map(p => p[1]))];
      const d = ps.map(p => m(c, p)).sort((x, y) => x - y);
      return { lat: Math.round(c[0] * 1e6) / 1e6, lon: Math.round(c[1] * 1e6) / 1e6, fotos: ps.length, espalhamento_m: Math.round(d[Math.floor(0.9 * (d.length - 1))]) };
    };
    const todas = ponto(pontos);
    if (todas.espalhamento_m <= ESPALHAMENTO_MAX_M || pontos.length < 4) return todas;
    // fotos em dois (ou mais) locais, ex. portaria e bloco do condomínio: usa o grupo com mais fotos (Daniel, 21/12/2026)
    const raio = ESPALHAMENTO_MAX_M / 2;
    let grupo = [];
    for (const sem of pontos) { const g = pontos.filter(p => m(sem, p) <= raio); if (g.length > grupo.length) grupo = g; }
    const resto = pontos.filter(p => !grupo.includes(p));
    if (grupo.length < 3 || !resto.length) return todas;
    const g = ponto(grupo);
    if (g.espalhamento_m > ESPALHAMENTO_MAX_M) return todas;
    const r = ponto(resto);
    return Object.assign(g, { grupoMaior: true, total: pontos.length, outros: resto.length, outrosDist_m: Math.round(m([g.lat, g.lon], [r.lat, r.lon])), outrosLat: r.lat, outrosLon: r.lon });
  }
  function gms(x) { const a = Math.abs(x); let g = Math.floor(a), mi = Math.floor((a - g) * 60), se = Math.round(((a - g) * 60 - mi) * 60 * 100) / 100; if (se >= 60) { se = 0; mi++; } if (mi >= 60) { mi = 0; g++; } return [g, mi, se]; }

  // ---------- formatos que o Daniel usa na ficha (comparação com a S1512 preenchida à mão, 12/12/2026) ----------
  const TIPOS_LOGR = { 'av': 'Avenida', 'r': 'Rua', 'rua': 'Rua', 'etr': 'Estrada', 'est': 'Estrada', 'estr': 'Estrada', 'tv': 'Travessa', 'trav': 'Travessa', 'al': 'Alameda', 'pc': 'Praça', 'pca': 'Praça', 'rod': 'Rodovia', 'rdv': 'Rodovia', 'lgo': 'Largo', 'lg': 'Largo', 'vl': 'Vila', 'beco': 'Beco', 'estrada': 'Estrada', 'avenida': 'Avenida' };
  function expandirLogradouro(t) { const m = s(t).match(/^(\S+?)\.?\s+(.*)$/); if (!m) return s(t); const k = nrm(m[1]).replace(/[^a-z]/g, ''); return TIPOS_LOGR[k] ? TIPOS_LOGR[k] + ' ' + m[2] : s(t); }
  const cepFmt = c => { const d = s(c).replace(/\D/g, ''); return d.length === 8 ? d.slice(0, 2) + '.' + d.slice(2, 5) + '-' + d.slice(5) : s(c); };
  const fracaoFmt = f => { const t = s(f).replace(/%/, '').trim(); const n = t.includes(',') ? numBr(t) : parseFloat(t); if (!Number.isFinite(n) || n <= 0) return ''; const pct = n <= 1 ? n * 100 : n; if (pct >= 99.995) return ''; let r = br(pct, pct >= 1 ? 2 : 4); if (pct < 1) r = r.replace(/0+$/, '').replace(/,(\d)$/, ',$10'); return r + '%'; };
  const ddmm = v => { const d = dataPy(v); return d ? ddmmaaaa(d) : s(v); };

  // ---------- montagem ----------
  // payloads que os agentes já gravam em simil/saida/S<nº>/ (etapa 1 e região), se vierem junto
  function lerAgentes(arqs) {
    const pacote = lerJson(arqs, /(^|\/)contingencia_agentes\.json$/) || {};
    const pay1 = lerJson(arqs, /(^|\/)payload_etapa1_[^/]*\.json$/) || pacote.payload_etapa1 || null;
    const regiao = lerJson(arqs, /(^|\/)regiao_sugerida\.json$/) || pacote.regiao_sugerida || null;
    const coord = Array.isArray(pacote.coordenadas) && pacote.coordenadas.length === 2 ? pacote.coordenadas.map(Number) : null;
    const pci = pacote.pci && typeof pacote.pci === 'object' ? pacote.pci : null;
    return { pay1, regiao, coord, pci };
  }

  // Terreno na contingência (Daniel, 29/12/2026): ficha de Unidade Isolada, sem nada da edificação, só o terreno da unidade
  const SO_TERRENO = /^\s*(terreno|lote|gleba)/i;
  const AVISO_TERRENO = 'Laudo de terreno elaborado na ficha de Unidade Isolada, com preenchimento apenas dos campos referentes ao terreno da unidade e sem informações de edificação, em atenção ao processo de contingência, conforme orientação aos credenciados encaminhada por e-mail pela GEHPA em 16/12/2026 (FAQ Contingência #5).';
  const DA_EDIFICACAO = ['uso', 'orientacao', 'vista', 'pisosSecos', 'pisosMolhados', 'paredesMolhadas', 'padraoUnidade', 'conservacaoUnidade', 'fachada', 'demaisFachadas', 'esquadrias', 'demaisEsquadrias',
    'fracao', 'avPriv', 'vagasCob', 'vagasDesc', 'condominio', 'vicios', 'danos', 'estabilidade', 'habitabilidade',
    // bloco "Terreno do Empreendimento" e condomínio: não se aplicam; o terreno vai só em "Terreno da Unidade"
    'posicaoTerreno', 'cota', 'cercamento', 'cercaFrente', 'cercaLF', 'conservacaoEmp', 'controle', 'infraEmp', 'ocupTerreno', 'nPredios', 'totalUnidades', 'padraoEmp', 'areaTerreno', 'testada'];
  // Daniel, 29/12/2026: largura e comprimento fixos na matrícula = retângulo. Só conclui com os lados opostos iguais e a área batendo.
  function formatoPelaMatricula(medidas, area) {
    if (/curv|raio|chanfr|segment|linha quebrada/i.test(medidas)) return '';
    const lado = re => { const t = medidas.split(';').filter(x => re.test(x)); if (t.length !== 1) return 0; const n = t[0].match(/\d[\d.]*(?:,\d+)?(?=\s*m)/g) || []; return n.length === 1 ? parseFloat(n[0].replace(/\./g, '').replace(',', '.')) : 0; };
    const a = lado(/m\s+(de|pela)\s+frente/i), b = lado(/m\s+(de|pelos?|nos)\s+fundos/i), c = lado(/direit/i), d = lado(/esquerd/i);
    if (!a || !c || a !== b || c !== d || Math.abs(a * c - Number(area)) > 0.01 * a * c) return '';
    return a === c ? 'Quadrado' : 'Retangular';
  }
  function aplicarSoTerreno(st, V, conf, pend) {
    Object.keys(st).forEach(k => { if (k.startsWith('ed_') || DA_EDIFICACAO.includes(k)) st[k] = ''; });
    st.divisao = ''; st._divisaoInterna = { quantidades: {}, outros: '' }; st.equipamentos = ''; st._equipamentos = [];
    st.categoria = 'Outros, Vide Inform. Complem.';   // a lista da ficha não tem Terreno
    const m = (conf._areas || []).find(b => b.tipo.startsWith('matricula') && b.medidas);
    if (m) {
      st.ter_unidade_lados = s(m.medidas);
      const f = formatoPelaMatricula(s(m.medidas), st.ter_unidade_area);
      if (f && f !== st.ter_unidade_formato) {
        if (st.ter_unidade_formato) pend.push('Formato do terreno: ' + f + ' pelas medidas da matrícula (o formulário trazia ' + st.ter_unidade_formato + ').');
        st.ter_unidade_formato = f;
      }
      for (let i = pend.length - 1; i >= 0; i--) if (pend[i].startsWith('Lados do terreno:')) pend.splice(i, 1);
      pend.push('Lados do terreno: transcritos da matrícula, confira.');
    }
    pend.push('Terreno: ficha de Unidade Isolada só com o terreno da unidade; confira o aviso da contingência nas Informações complementares.');
  }

  function montarProjeto(arqs, cfg) {
    cfg = cfg || {};
    const pend = [];
    const V = lerJson(arqs, /(^|\/)simil_vistoria\.json$/);
    if (!V || !V.dados) throw new Error('Não encontrei o simil_vistoria.json nesta pasta. Preencha a vistoria no dashboard primeiro.');
    let D = lerJson(arqs, /^simil_decisao\.json$/) || {};
    const conf = lerConferencia(arqs[acharArquivo(arqs, /(^|\/)simil_conferencia\.md$/)] || '');
    const convTxt = arqs[acharArquivo(arqs, /^01[^/]*\/[^/]+\.txt$/i)] || '';
    const conv = lerConvocacao(convTxt);
    const { pay1, regiao, coord, pci } = lerAgentes(arqs);
    const p1 = id => campo1(pay1, id);
    const d = V.dados;

    const atividade = s(p1('atividade') || conf['Atividade'] || conv.atividade || cfg.atividade).toUpperCase();
    let ficha;
    if (/^B43[78]$/.test(atividade)) ficha = 'lai';
    else if (EM_PREDIO.test(s(V.tipologia)) && !/casa/i.test(s(V.tipologia))) ficha = 'predio';
    else if (ISOLADAS.test(s(V.tipologia))) ficha = 'isolada';
    else { ficha = 'isolada'; pend.push(`Tipologia "${s(V.tipologia)}" não reconhecida: usei a ficha de Unidade Isolada.`); }

    // etapa 3 (valores, graus, equação, informações complementares): regras de simil/etapa3.py
    // B438: dois modelos na mesma ficha. O imóvel pronto (_Casa) segue o caminho de sempre; o terreno entra em montarLai.
    const doisModelos = atividade === 'B438';
    let e3T = null;
    if (doisModelos) {
      D = lerJson(arqs, /^simil_decisao_Casa\.json$/) || {};
      const DT = lerJson(arqs, /^simil_decisao_Terreno\.json$/) || {};
      e3T = etapa3(arquivosDoModelo(arqs, 'Terreno'), V, pay1, DT, cfg);
      e3T.conferir.forEach(x => pend.push('Terreno: ' + x));
      if (!Object.keys(DT).length) pend.push('Terreno: falta a sua decisão de valor na Central; o valor ficou em branco.');
    }
    const e3 = etapa3(doisModelos ? arquivosDoModelo(arqs, 'Casa') : arqs, V, pay1, D, cfg);
    const c3 = e3.campos;
    e3.conferir.forEach(x => pend.push(doisModelos ? 'Imóvel pronto: ' + x : x));
    if (!Object.keys(D).length && !e3.semResumo) pend.push((doisModelos ? 'Imóvel pronto: s' : 'S') + 'em simil_decisao' + (doisModelos ? '_Casa' : '') + '.json: o valor adotado é decisão sua na Central; valor, mínimo e máximo ficaram em branco.');
    const adj = e3.adj != null ? e3.adj : adjudicado(arqs, V, cfg)[0] === 'sim';

    // etapa 1 (regras de simil/mapear_simil.py): vem do payload da etapa 1, ou da mesma regra pelo tipo de vistoria
    if (!pay1) pend.push('Sem o payload da etapa 1 dos agentes (simil/saida/S<nº>/payload_etapa1_*.json): cadastro, matrícula e áreas averbadas vieram só da conferência ou ficaram em branco.');
    const finalidade = p1('finalidadeAvaliacao') || (adj ? 'Adjudicado' : 'Aquisição');
    const fatores = p1('fatoresLimitante') || (adj ? 'Situação Paradígma: Imóvel considerado como os imóveis assemelhados e/ou tal como descrito na documentação' : 'Imóvel Considerado na Sua Real Condição');
    const interessado = p1('interessadoAvaliacao') || (adj ? 'Unidade CAIXA' : 'Cliente Agência ou de CCA');
    if (pay1 && Array.isArray(pay1.revisar)) pay1.revisar.forEach(x => pend.push('Etapa 1 (agentes): ' + x));

    const munConf = conf['Município'] || (s(conf['Cidade/UF']).split('/')[0]);
    const municipio = titulo(p1('municipioUnidade') && nrm(p1('municipioUnidade')) === nrm(munConf) ? p1('municipioUnidade') : munConf);
    const uf = s(conf['Cidade/UF']).split('/')[1] || '';
    const bairro = titulo(conf['Bairro']);
    let numero = p1('numeroImovel') || conf._numero;
    if (!numero && conf._logradouro && SO_TERRENO.test(s(V.tipologia))) {   // a matrícula do terreno costuma vir sem o número
      const m = s(conv.endereco).match(/^(.+?),\s*(\d+)\b/);
      if (m && nrm(conf._logradouro).endsWith(nrm(m[1]))) { numero = m[2]; pend.push('Número do endereço (' + numero + '): veio da convocação, a matrícula não traz. Confira.'); }
    }
    const endBase = conf._logradouro ? expandirLogradouro(titulo(conf._logradouro)) + (numero ? ', ' + numero : '') : expandirLogradouro(titulo(conf['Endereço']));
    const compl = complementoFmt(conf._complemento, conf._bloco);
    const endereco = [endBase, compl].filter(Boolean).join(', ');
    const mat = s(conf['Matrícula RGI']);
    const matNum = p1('numeroUnidade_matricula') || (mat.match(/^(\d+)/) || [])[1] || '';
    const matOf = p1('cadastroUnidade') || ((mat.match(/Of[íi]cio:\s*(\d+)/) || [])[1] || '').replace(/^0+(?=\d)/, '');
    const matCart = (mat.match(/Cart[óo]rio:\s*(\d+)/) || [])[1] || '';
    const matData = dataPy(p1('referenciaMatricula'));
    const hoje = new Date(); const hojeISO = isoData(hoje);
    // regra do Daniel (14/12/2026): a data da matrícula é sempre conferida antes de emitir o laudo
    const matLida = s(p1('referenciaMatricula'));
    if (!matLida) pend.push('CONFIRA a data da matrícula: não foi lida no documento e ficou em branco na ficha.');
    else if (!matData || isoData(matData) !== matLida.slice(0, 10).split('/').reverse().join('-') && isoData(matData) !== matLida.slice(0, 10) || matData > hoje || matData.getFullYear() < 1976) pend.push('CONFIRA a data da matrícula: "' + matLida + '" não é uma data possível.');
    else pend.push('CONFIRA a data da matrícula: a ficha está com ' + ddmmaaaa(matData) + ', lida no documento' + ((hoje - matData) / 864e5 > 30 ? ' (mais de 30 dias)' : '') + '. Compare com a certidão e veja se o ano tem 4 dígitos.');

    // região: o que o agente de região sugeriu para o SIMIL (simil/saida/S<nº>/regiao_sugerida.json)
    const R = regiao || {};
    if (!regiao) pend.push('Região (infraestrutura, serviços, usos, padrão, via, contexto e influências): sem o regiao_sugerida.json dos agentes. Preencher na ficha.');
    else pend.push('Região: transcrita do regiao_sugerida.json dos agentes (confiança ' + s(R.confianca || '?') + '). ' + s(R.observacao));

    const sig = Object.assign({}, cfg.signatarios || {});
    if (!s(sig.empresa) && conf['Empresa']) sig.empresa = conf['Empresa'];
    if (!s(sig.cnpj) && conf['CNPJ']) sig.cnpj = conf['CNPJ'];
    sig.cnpj = s(sig.cnpj).replace(/\D/g, '');
    if (!s(sig.rt) && conf['A/C']) sig.rt = titulo(conf['A/C']);
    const NOMES_SIG = { rt: 'responsável técnico', formacao: 'formação', crea: 'CREA/CAU', cpfMat: 'CPF do RT', empresa: 'empresa', cnpj: 'CNPJ', repLegal: 'representante legal', cpfRep: 'CPF do representante', local: 'local de emissão' };
    const faltaSig = Object.keys(NOMES_SIG).filter(k => !s(sig[k])).map(k => NOMES_SIG[k]);
    if (faltaSig.length) pend.push('Signatários: falta ' + faltaSig.join(', ') + '. Preencha uma vez em "Dados dos signatários" no dashboard (ou no quadro 1 do importador).');

    const semReq = V.requisito_nao_atendido === false || V.requisito_nao_atendido === undefined || V.requisito_nao_atendido === null;
    const num = v => (v === undefined || v === null || v === '') ? '' : String(v);
    // Número do contrato (cabeçalho): o mesmo Contrato Administração das informações complementares (adjudicado)
    let contratoCab = s(c3.contrato);
    if (!contratoCab && adj) {
      const [ct, origem] = contratoAdm(arqs, D); contratoCab = ct;
      if (ct && origem) pend.push('Contrato Administração ' + ct + ': lido ' + origem + ', confira o número');
      else if (!ct) pend.push('Adjudicado sem o número do Contrato Administração: preencha "Número do contrato" no cabeçalho.');
    }
    const comuns = {
      modeloNo: /\.\d{2}\.\d{2}\.\d{2}$/.test(s(V.os)) ? s(V.os) : s(V.os) + '.01', versao: '1', sigilo: '#INTERNO.CAIXA',
      unidadeDemandante: s(conv.demandante),
      contrato: contratoCab,   // Número do contrato do cabeçalho = Contrato Administração
      uf, municipio, distrito: municipio, bairro, endereco, cep: cepFmt(p1('cep') || conf['CEP']), cadMunicipal: p1('cadastro') || conf._inscricao,
      finalidade, objetivo: p1('objetivoAvaliacao') || 'Valor de Compra e Venda', interessado,
      pressupostos: fatores,
      infraUrbana: (R.infraestrutura || []).join(', '), servicos: (R.servicos || []).join(', '), usosLogradouro: (R.usosPredominantes || []).join(', '),
      padraoRegiao: s(R.padraoRegiao), viaAcesso: s(R.viaAcesso), contextoUrbano: s(R.contextoUrbano), influVal: s(R.valorizantes), influDes: s(R.desvalorizantes),
      vistoria: s(d.tipoVistoria), dataVistoria: s(d.dataVistoria), ocupacao: s(d.ocupacao),
      orientacao: s(d.orientacao), vista: s(d.vista),
      pisosSecos: s(d.pisoSecas), pisosMolhados: s(d.pisosMolhadas), paredesMolhadas: s(d.paredesMolhadas),
      padraoUnidade: s(d.padraoAcabamento), conservacaoUnidade: s(d.estadoConservacao),
      vicios: s(d.patViciosGraves), danos: s(d.patOutros), estabilidade: 'Aparentemente Possui', habitabilidade: 'Aparentemente Possui', // regra do Daniel (12/12/2026); o formulário traz a opção errada
      conformidade: s(d.imovelReal),
      garantia: '', // regra do Daniel (12/12/2026): a manifestação sobre a garantia é dele, na revisão
      _requirements: { gerais: [], fgts: [], compra: [] },
      performance: s(d.performancePercebida), ofertas: s(d.nivelOferta), liquidez: s(d.liquidezInferida), metodo: s(d.metodoEspecificacao),
      fundamentacao: s(c3.fundamentacao), precisao: s(c3.precisao),
      situacao: fatores,
      tipoValor: 'Valor de Compra e Venda', dataRef: s(d.dataVistoria),
      areaRef: num(c3.area), valorUnit: num(c3.rsm2),
      valorAvaliacao: num(c3.valor), valorExtenso: s(c3.extenso),
      valorMin: num(c3.minimo), valorMax: num(c3.maximo),
      equacao: s(c3.equacao),
      matNumero: matNum, matOficio: matOf, matCartorio: matOf, matUF: p1('ufUnidade') || uf, matComarca: titulo(p1('municipioUnidade')),
      matData: matData ? isoData(matData) : '', matCNM: p1('codigoNacionalMatricula') || conf._cnm,
      documentos: documentosLaudo(arqs), informacoes: s(c3.informacoes),
      rt: s(sig.rt), formacao: s(sig.formacao), crea: s(sig.crea), cpfMat: s(sig.cpfMat), empresa: s(sig.empresa), cnpj: s(sig.cnpj), repLegal: s(sig.repLegal), cpfRep: s(sig.cpfRep),
      local: s(sig.local), dataEmissao: hojeISO
    };
    if (!semReq) pend.push('A vistoria marcou requisito não atendido: selecione os requisitos e a justificativa na ficha.');
    if (!comuns.cadMunicipal) pend.push('Cadastro municipal não encontrado.');
    // regra dos agentes (PLANO_NOVA_ORDEM): adjudicado -> o ponto vem do endereço, o GPS das fotos não vale.
    // Se o agente de modelos já tem o ponto confirmado (ficha.json do modelo), usa esse.
    const gps = coord ? { lat: coord[0], lon: coord[1], fotos: 0, espalhamento_m: 0, doModelo: true } : coordenadas(cfg.gps);
    if (gps && gps.espalhamento_m <= ESPALHAMENTO_MAX_M) {
      const [ag, am, as] = gms(gps.lat), [og, om, os] = gms(gps.lon);
      Object.assign(comuns, { lat: String(gps.lat), lon: String(gps.lon), latHem: gps.lat < 0 ? 'Sul' : 'Norte', latGraus: String(ag), latMin: String(am), latSeg: String(as), lonGraus: String(og), lonMin: String(om), lonSeg: String(os), datum: 'WGS84' });
      pend.push(gps.doModelo ? 'Coordenadas: as da ficha do agente de modelos.' : gps.grupoMaior ? `Coordenadas: as fotos ficaram em dois locais; usada a mediana do grupo com mais fotos (${gps.fotos} de ${gps.total}, 90% delas a até ${gps.espalhamento_m} m do ponto). As outras ${gps.outros} ficam a ${gps.outrosDist_m} m (${gps.outrosLat}; ${gps.outrosLon}). Datum WGS84. Confira.` + (adj ? ' Imóvel adjudicado: confira se o ponto bate com o endereço.' : '') : `Coordenadas: mediana do GPS de ${gps.fotos} fotos (90% delas a até ${gps.espalhamento_m} m do ponto). Datum WGS84, o do GPS das fotos.` + (adj ? ' Imóvel adjudicado: confira se o ponto bate com o endereço.' : ''));
    } else if (gps) pend.push(`Coordenadas: as fotos se espalham ${gps.espalhamento_m} m (limite ${ESPALHAMENTO_MAX_M} m), ponto não confiável. Mediana ${gps.lat}; ${gps.lon}. Confira e preencha na ficha.`);
    else if (adj) pend.push('Coordenadas: imóvel adjudicado, o ponto vem do ENDEREÇO (o GPS das fotos não vale). Preencha na ficha.');
    else pend.push('Coordenadas: as fotos não têm GPS. Preencha na ficha (ex.: pelo carimbo da selfie).');
    pend.push('Manifestação sobre a aceitação em garantia: em branco, é sua na revisão.');

    if (conf._fracaoConferir) pend.push('Fração ideal: ' + conf._fracaoConferir);
    // terreno: vale o formulário; em branco, o que a matrícula diz (valor calculado pelos agentes não entra)
    const daMatricula = [], infoAreas = [];   // áreas que não vieram escritas no formulário nem na etapa 1: vão como informação no laudo (Daniel, 20/12/2026)
    const maiusc = t => t.charAt(0).toUpperCase() + t.slice(1);
    // área achada direto nos documentos lidos (simil_conferencia.md): matrícula primeiro, depois outros (laudo anterior), depois IPTU
    const docArea = (campos, tipos, aceita) => {
      for (const t of tipos) for (const b of conf._areas || []) {
        if (!b.tipo.startsWith(t)) continue;
        for (const k of campos) { const v = areaNum(b.campos[k]); if (v && (!aceita || aceita(v, b))) return { v, arq: b.arq, tipo: b.tipo, campo: k }; }
      }
      return null;
    };
    const terreno = (doForm, id, rotulo, doDoc) => {
      const v = numBR(doForm);
      if (v) {   // o formulário pode ter recebido uma área calculada (releitura de 20/12/2026): o aviso continua indo para o laudo
        const r = doDoc && doDoc(); if (r && r.calc && Math.abs(r.v - v) < 0.01) infoAreas.push(`${maiusc(rotulo)} de ${fmtBR(r.v)} m² ${r.conta}.`);
        return String(v);
      }
      const c = ((pay1 || {}).campos || []).find(x => x.id === id), n = c && !/CALCULADO/.test(s(c.obs || c.observacao) + s(c.origem).toUpperCase()) ? numBR(s(c.valor)) : NaN;
      if (n) { daMatricula.push(rotulo + ' ' + s(c.valor)); return String(n); }
      const r = doDoc && doDoc(); if (!r) return '';
      if (r.calc) infoAreas.push(`${maiusc(rotulo)} de ${fmtBR(r.v)} m² ${r.conta}.`);   // Daniel: só avisar quando a área for calculada
      return String(r.v);
    };
    // sem a área escrita em documento nenhum: calcula pelas medidas do lote no documento (matrícula primeiro)
    const pelasMedidas = doDono => {
      for (const t of ['matricula', 'outro']) for (const b of conf._areas || []) {
        if (!b.tipo.startsWith(t) || !b.medidas || !doDono(b.dono)) continue;
        const a = areaPelasMedidas(b.medidas); if (a) return { v: a.v, calc: true, conta: t === 'matricula' ? a.conta : a.conta.replace('na matrícula', 'no documento ' + b.arq), arq: b.arq };
      }
      return null;
    };
    const ehCondominio = dono => /pr[eé]dio|condom/i.test(dono), ehDaUnidade = dono => !dono || /pr[oó]pria unidade|unidade/i.test(dono) && !/condom/i.test(dono);
    // casa em condomínio: fração ideal menor que 1, ou a matrícula separa o terreno do condomínio do da casa
    const fr = parseFloat(conf._fracao);
    const emCondominio = (fr > 0 && fr < 0.999) || (conf._areas || []).some(b => { const a = areaNum(b.campos.area_terreno_condominio_m2), p = areaNum(b.campos.area_terreno_privativo_m2); return a && p && a > p; });
    const terrenoPredio = () => docArea(['area_terreno_condominio_m2', 'area_terreno_m2'], ['matricula', 'outro', 'iptu'], (v, b) => v >= 20 && v !== areaNum(b.campos.area_construida_m2)) || pelasMedidas(dono => !dono || ehCondominio(dono));
    const terrenoCondCasa = () => emCondominio ? (docArea(['area_terreno_condominio_m2', 'area_terreno_m2'], ['matricula', 'outro'], (v, b) => v !== areaNum(b.campos.area_terreno_privativo_m2)) || pelasMedidas(ehCondominio)) : null;
    const terrenoCasa = () => docArea(['area_terreno_privativo_m2'], ['matricula', 'outro', 'iptu']) || (emCondominio ? null : docArea(['area_terreno_m2'], ['matricula', 'outro', 'iptu']) || pelasMedidas(ehDaUnidade));

    const semTotal = !conf._areaTotal && conf._areaConstruida;
    if (semTotal && ficha === 'isolada') pend.push('Área: os documentos só trazem a área construída, ' + conf._areaConstruida + ' m². Confira.');

    let st;
    if (ficha === 'isolada') {
      st = Object.assign({}, comuns, {
        grupoModelo: 'Unidade Isolada Construção', dataVistoria: ddmm(d.dataVistoria),
        fracao: fracaoFmt(conf._fracao), avPriv: num(numBr((semTotal ? conf._areaConstruida : conf._areaTotal).replace(/m2|m²/i, ''))),
        categoria: p1('categoria') || (/casa|sobrado/i.test(V.tipologia) ? 'Casa' : titulo(V.tipologia)),
        uso: /resid/i.test(d.uso) ? 'Residencial' : s(d.uso),
        ed_insercao: s(d.insercao), ed_uso: s(d.uso), ed_teto: s(d.teto), ed_cobertura: s(d.cobertura), ed_paredes: s(d.paredesExternas),
        fachada: s(d.fachadaPrincipal), demaisFachadas: s(d.fachadaDemais), esquadrias: s(d.esquadriasPrincipal), demaisEsquadrias: s(d.esquadriasDemais),
        ed_idade: faixaIdade(d.idadeAparente),
        ed_subsolos: s(d.pavSubsolo), ed_terreos: s(d.pavTerreo), ed_mezaninos: s(d.pavMezanino), ed_sobrelojas: s(d.pavSobreloja), ed_outros_pav: s(d.pavSuperiores), ed_coberturas: s(d.pavCobertura),
        ed_localizacao: s(d.implantacao), ed_vista: s(d.vista), ed_orientacao: s(d.orientacao),
        vagasCob: s(d.vagasCobertas), vagasDesc: s(d.vagasDescobertas),
        ter_unidade_area: terreno(d.terrenoArea, 'terreno_area', 'área do terreno da unidade', terrenoCasa), ter_unidade_testada: terreno(d.terrenoTestada, 'terreno_testada', 'testada da unidade'),
        ter_unidade_posicao: s(d.terrenoPosicao), ter_unidade_greide: s(d.terrenoCota), ter_unidade_formato: s(d.terrenoFormato), ter_unidade_inclinacao: s(d.terrenoInclinacao),
        ter_unidade_cercamento: s(d.terrenoCercamento), ter_unidade_frente: s(d.terrenoCercFrente), ter_unidade_laterais: s(d.terrenoCercLateral), ter_unidade_vocacao: s(d.terrenoVocacao),
        posicaoTerreno: s(d.terrenoPosicao), cota: s(d.terrenoCota),
        cercamento: s(d.terrenoCercamento), cercaFrente: s(d.terrenoCercFrente), cercaLF: s(d.terrenoCercLateral),
        conservacaoEmp: s(d.empConservacao), controle: s(d.empControleAcesso), infraEmp: (V.infra_empreendimento || []).join(', '), ocupTerreno: (V.ocupacao_terreno || []).join(', '),
        nPredios: s(d.empNrPredios), totalUnidades: s(d.empTotalUnidades), padraoEmp: s(d.empPadrao),
        areaTerreno: terreno(d.empArea, 'emp_area', 'área do terreno do condomínio', terrenoCondCasa), testada: terreno(d.empTestada, 'emp_testada', 'testada do terreno do condomínio')
      });
      // casa em condomínio sem a área do lote da casa em documento: terreno do condomínio x fração ideal (Daniel, 20/12/2026)
      const loteFr = emCondominio && numBR(st.areaTerreno) && fr > 0 ? Math.round(Number(st.areaTerreno) * fr * 100) / 100 : 0;
      if (loteFr && (!st.ter_unidade_area || (Math.abs(Number(st.ter_unidade_area) - loteFr) < 0.01 && !docArea(['area_terreno_privativo_m2'], ['matricula', 'outro', 'iptu'])))) {
        const v = loteFr;
        st.ter_unidade_area = String(v);
        infoAreas.push(`Área do terreno da unidade de ${fmtBR(v)} m² calculada pela fração ideal (${String(fr).replace('.', ',')}) sobre a área do terreno do condomínio (${fmtBR(Number(st.areaTerreno))} m²).`);
      }
      if (/condom/i.test(s(d.insercao)) || s(d.empConservacao)) pend.push('Casa em condomínio: confira no formulário os dados do empreendimento (nº de prédios, total de unidades, padrão, área e testada do terreno).');
      pend.push('Lados do terreno: preencher na ficha.');
    } else if (ficha === 'predio') {
      let priv = numBr(p1('privUnidadeAverb')), comA = numBr(p1('comunsAverbada'));
      // sem a área no payload da etapa 1: o que os documentos dizem (matrícula, depois laudo anterior, depois IPTU)
      if (priv == null) {
        const r = docArea(['area_privativa_m2', 'area_construida_m2'], ['matricula', 'outro', 'iptu']);
        if (r) priv = r.v;
      }
      if (comA == null) {
        const r = docArea(['area_comum_m2'], ['matricula']);
        if (r) comA = r.v;
        else {
          const m = (conf._areas || []).find(b => b.tipo.startsWith('matricula') && areaNum(b.campos.area_total_m2) && priv != null && areaNum(b.campos.area_total_m2) > priv);
          // Daniel (21/12/2026): sem a comum escrita, ela é a diferença entre a total e a privativa da matrícula, avisada no laudo
          if (m) { const tot = areaNum(m.campos.area_total_m2); comA = Math.round((tot - priv) * 100) / 100; infoAreas.push(`Área comum de ${fmtBR(comA)} m² calculada pela diferença entre a área total (${fmtBR(tot)} m²) e a área privativa (${fmtBR(priv)} m²) constantes na matrícula.`); }
        }
      }
      st = Object.assign({}, comuns, {
        categoria: /sala/i.test(V.tipologia) ? 'Sala comercial' : /loja/i.test(V.tipologia) ? 'Loja em prédio' : /vaga/i.test(V.tipologia) ? 'Vaga de garagem autônoma' : 'Apartamento',
        uso: s(d.uso), posicaoFisica: s(d.posicaoFisica), andar: s(d.andar), qtdAndar: s(d.unidadesAndar),
        pavUnidade: s(d.pavimentosUnidade), cobertura: s(d.cobertura), paredes: s(d.paredesInternas),
        fracao: fracaoFmt(conf._fracao),
        avPriv: num(priv), avCom: num(comA),
        vcLivre: s(d.vagasCobertasLivres), vdLivre: s(d.vagasDescobertasLivres), vcBloq: s(d.vagasCobertasBloqueadas), vdBloq: s(d.vagasDescobertasBloqueadas),
        implantacao: s(d.insercao), destinacao: s(d.predioDestinacao), pavPredio: s(d.predioPavimentos), subsolos: s(d.predioSubsolos), elevadores: s(d.predioElevadores),
        unidadesPredio: s(d.predioUnidades), conservacaoPredio: s(d.predioConservacao), idade: faixaIdade(d.idadeAparente).replace(/≤/g, '<='),
        fachada: s(d.fachadaPrincipal), demaisFachadas: s(d.fachadaDemais), esquadrias: s(d.esquadriasPrincipal), demaisEsquadrias: s(d.esquadriasDemais),
        padraoPredio: s(d.predioPadrao), cercamento: s(d.empCercamento), controle: s(d.empControleAcesso),
        cercaFrente: s(d.empCercFrente), cercaLF: s(d.empCercLateral),
        conservacaoEmp: s(d.empConservacao), posicaoTerreno: s(d.empPosicao), cota: s(d.empCota),
        condominio: s(d.condominioValor), nPredios: s(d.empNrPredios), totalUnidades: s(d.empTotalUnidades), padraoEmp: s(d.empPadrao),
        areaTerreno: terreno(d.empArea, 'emp_area', 'área do terreno do condomínio', terrenoPredio), testada: terreno(d.empTestada, 'emp_testada', 'testada do terreno do condomínio'),
        ocupacaoTerreo: (V.ocupacao_terreo || []).join(', '), ocupTerreno: (V.ocupacao_terreno || []).join(', '), infraEmp: (V.infra_empreendimento || []).join(', '),
        // regra do Daniel (12/12/2026): o que não é atestado (pisos/paredes "Outros") vale também para a circulação e a cobertura
        pisoCirculacao: s(d.circulacaoPiso) || (/^outros/i.test(s(d.pisoSecas)) ? s(d.pisoSecas) : ''),
        paredesCirculacao: s(d.circulacaoParede) || (/^outros/i.test(s(d.paredesMolhadas)) ? s(d.paredesMolhadas) : ''),
        caracCobertura: s(d.caracterizacaoCobertura) || (/^outros/i.test(s(d.pisoSecas)) ? 'Outros' : '')
      });
      const faltaEmp = [['nº de prédios', st.nPredios], ['total de unidades', st.totalUnidades], ['padrão do empreendimento', st.padraoEmp], ['área do terreno', st.areaTerreno], ['testada', st.testada], ['cercamento frente', st.cercaFrente], ['cercamento laterais/fundos', st.cercaLF]].filter(([, v]) => !v).map(([r]) => r);
      if (faltaEmp.length) pend.push('Empreendimento/terreno sem resposta no formulário de vistoria: ' + faltaEmp.join(', ') + '. Preencher no formulário (ou na ficha).');
      if (priv == null) pend.push('Área privativa averbada: nenhum documento lido traz a área da unidade, ficou em branco.');
      if (!st.condominio) pend.push('Taxa de condomínio: sem valor no formulário de vistoria.');
      if (!st.fracao) pend.push('Fração ideal não encontrada nos documentos.');
    } else {
      st = montarLai(V, d, comuns, R, atividade, pend, conf, semReq, { pci, p1, terreno, e3T, blocosP: e3.info.blocos });
    }

    if (ficha !== 'lai') Object.keys(st).forEach(k => { if (typeof st[k] === 'string' && /^Outr[oa]s, Vide Inform\. Compl$/.test(st[k])) st[k] += '.'; });
    if (ficha === 'isolada' && st.paredesMolhadas === 'Azulejo') { st.paredesMolhadas = ''; pend.push('Paredes molhadas: o formulário diz Azulejo, que não existe na lista da ficha de casa da Caixa. Escolha a opção na ficha.'); }
    if (daMatricula.length) pend.push('Terreno em branco no formulário, preenchido pela matrícula (confira): ' + daMatricula.join('; ') + '.');
    if (ficha !== 'lai') {
      const q = {}; COMODOS_UNID.forEach(([k, n]) => { const v = int(d[k]); if (v > 0) q[n] = v; });
      st._divisaoInterna = { quantidades: q, outros: '' };
      st.divisao = COMODOS_UNID.filter(([k]) => int(d[k]) > 0).map(([k, n]) => int(d[k]) + ' ' + n).join(', ');
      st._equipamentos = Array.isArray(V.equipamentos) && V.equipamentos.length ? equipParaFicha(V.equipamentos, EQUIP_FORM) : [];
      st.equipamentos = EQUIP_FORM.filter(x => st._equipamentos.includes(x)).join(', ');
    }

    const soTerreno = ficha === 'isolada' && SO_TERRENO.test(s(V.tipologia));
    if (soTerreno) aplicarSoTerreno(st, V, conf, pend);
    if (ficha !== 'lai') {
      const nat = naoAtestados(ficha, st).filter(x => !(soTerreno && x.startsWith('Categoria :')));
      if (nat.length) st.informacoes = [nat.join('\n'), st.informacoes].filter(Boolean).join('\n\n');
      if (infoAreas.length) st.informacoes = [st.informacoes, infoAreas.join('\n')].filter(Boolean).join('\n\n');
      if (soTerreno) st.informacoes = [AVISO_TERRENO, 'Categoria: ' + titulo(s(V.tipologia) === 'lote' ? 'terreno' : V.tipologia), st.informacoes].filter(Boolean).join('\n\n');
    }
    const fotos = (V.fotos || []).slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).map(f => ({ nome: f.nome, legenda: [f.legenda, f.descricao].filter(Boolean).join(' ') }));
    if (!fotos.length) pend.push('A vistoria não tem fotos selecionadas.');

    return {
      ficha, fichaNome: FICHAS[ficha].nome, arquivoFicha: FICHAS[ficha].arquivo, state: st, fotos, pendencias: pend,
      resumo: {
        os: s(V.os), tipologia: s(V.tipologia), atividade, adjudicado: adj,
        valor: c3.valor ?? NaN, vmin: c3.minimo ?? NaN, vmax: c3.maximo ?? NaN, area: c3.area ?? NaN, unit: c3.rsm2 ?? '',
        graus: { fundamentacao: s(c3.fundamentacao), precisao: s(c3.precisao), pontos: e3.info.pontos || null, amplitude: e3.info.amplitude },
        pontos: e3.info.pontos || null, agentes: { etapa1: !!pay1, regiao: !!regiao }
      }
    };
  }

  // regra do Daniel (12/12/2026): bloco sempre na frente e apartamento como "Apto". Ex.: "Bl 04 Apto 401"
  function complementoFmt(compl, bloco) {
    let bl = '', ap = '';
    const blSo = s(bloco).match(/^(?:N[º°o]\.?\s*)?([A-Z0-9]{1,4})$/i);  // bloco só com o número/letra (ex.: "8")
    if (blSo) bl = blSo[1];
    let t = [s(compl), blSo ? '' : s(bloco)].filter(Boolean).join(' ');
    if (!t && !bl) return '';
    t = t.replace(/\b(?:BLOCO|BLOC|BLC|BL)\b\.?\s*(?:N[º°o]\.?\s*)?([A-Z0-9]+)\b/i, (m, x) => { if (!bl) bl = x; return ' '; });
    t = t.replace(/\b(?:APARTAMENTO|APTO|APT|AP)\b\.?\s*(?:N[º°o]\.?\s*)?(\d+[A-Z]?)\b/i, (m, x) => { ap = x; return ' '; });
    const resto = titulo(t.replace(/[,;-]+/g, ' ').replace(/\s+/g, ' ').trim());
    if (/^\d+$/.test(bl)) bl = bl.replace(/^0+(?=\d)/, '').padStart(2, '0'); else bl = bl.toUpperCase();
    if (/^\d/.test(ap)) ap = ap.replace(/^0+(?=\d)/, '');
    return [bl && 'Bl ' + bl, ap && 'Apto ' + ap, resto].filter(Boolean).join(' ');
  }

  // regra do Daniel (12/12/2026): todo campo da ficha preenchido com "Outros" vai para as informações complementares como "<campo> : Não atestado"
  const ROTULOS = {"predio":{"modeloNo":"OS nº","versao":"Versão","sigilo":"Grau de sigilo","unidadeDemandante":"Unidade demandante","contrato":"Número do contrato","categoria":"Categoria","Apartamento":"Sala comercial","uf":"UF","municipio":"Município do imóvel","distrito":"Distrito / Localidade / Cidade","bairro":"Bairro","endereco":"Endereço do imóvel","cadMunicipal":"Cadastro Municipal","cep":"CEP","lat":"Latitude","lon":"Longitude","datum":"Datum","finalidade":"Finalidade","objetivo":"Objetivo","interessado":"Interessado","pressupostos":"Pressupostos, ressalvas e fatores limitantes","infraUrbana":"Infraestrutura urbana","servicos":"Serviços públicos e comunitários","padraoRegiao":"Padrão das edificações na região","usosLogradouro":"Usos predominantes no logradouro","viaAcesso":"Via de acesso ao endereço","contextoUrbano":"Região no contexto urbano","influVal":"Influências valorizantes","influDes":"Influências desvalorizantes","vistoria":"Vistoria","dataVistoria":"Data da vistoria","uso":"Uso da unidade","ocupacao":"Ocupação","posicaoFisica":"Posição física","andar":"Andar","qtdAndar":"Qtd. unidades no andar","orientacao":"Orientação solar","vista":"Vista","pavUnidade":"Nº pavimentos da unidade","cobertura":"Unidade cobertura?","condominio":"Taxa de condomínio","fracao":"Fração ideal","paredes":"Paredes","pisosSecos":"Pisos secos","pisosMolhados":"Pisos molhados","paredesMolhadas":"Paredes molhadas","padraoUnidade":"Padrão de acabamento","conservacaoUnidade":"Estado de conservação","divisao":"Divisão interna","equipamentos":"Equipamentos da unidade / empreendimento","avPriv":"Averbada privativa unidade","avDesc":"Averbada privativa descontínua","avCom":"Averbada comum","navPriv":"Não averbada privativa unidade","navDesc":"Não averbada privativa descontínua","navCom":"Não averbada comum","vcLivre":"Vagas cobertas livres","vcBloq":"Vagas cobertas bloqueadas","vdLivre":"Vagas descobertas livres","vdBloq":"Vagas descobertas bloqueadas","implantacao":"Implantação / Inserção","destinacao":"Destinação","pavPredio":"Nº de pavimentos","subsolos":"Nº de subsolos","elevadores":"Nº de elevadores","unidadesPredio":"Nº de unidades no prédio","ocupacaoTerreo":"Ocupação do térreo","conservacaoPredio":"Estado de conservação do prédio","idade":"Idade estimada","fachada":"Acabamento fachada principal","demaisFachadas":"Acabamento demais fachadas","esquadrias":"Esquadrias fachada principal","demaisEsquadrias":"Esquadrias demais fachadas","pisoCirculacao":"Piso áreas de circulação","paredesCirculacao":"Paredes áreas de circulação","caracCobertura":"Caracterização da cobertura","padraoPredio":"Padrão do prédio","nPredios":"Nº de prédios","totalUnidades":"Total de unidades","ocupTerreno":"Ocupação do terreno","padraoEmp":"Padrão do empreendimento","infraEmp":"Infraestrutura do empreendimento","conservacaoEmp":"Estado de conservação do empreendimento","areaTerreno":"Área do terreno","testada":"Testada","posicaoTerreno":"Posição","cota":"Cota / Greide","cercamento":"Cercamento","cercaFrente":"Cercamento frente","cercaLF":"Cercamento laterais/fundos","controle":"Controle de acesso","vicios":"Vícios de construção graves","danos":"Outros danos graves","estabilidade":"Estabilidade e solidez","habitabilidade":"Condições de habitabilidade","garantia":"Possibilidade de aceitação como garantia","conformidade":"Conformidade com a documentação","reqGerais":"Requisitos gerais não atendidos","reqFgts":"Requisitos FGTS/MCMV não atendidos","justGarantia":"Justificativa da negativa","performance":"Performance percebida","ofertas":"Nível de ofertas","liquidez":"Liquidez","metodo":"Método","fundamentacao":"Grau de fundamentação","precisao":"Grau de precisão","situacao":"Situação considerada","tipoValor":"Tipo de valor determinado","dataRef":"Data de referência","areaRef":"Área de referência","valorUnit":"Valor unitário","valorAvaliacao":"Valor de avaliação","valorExtenso":"Valor por extenso","valorMin":"Valor mínimo admissível","valorMax":"Valor máximo admissível","equacao":"Equação / modelo de regressão","matriculaCadastro":"Matrícula da unidade","documentos":"Documentos referentes ao imóvel e/ou trabalho","informacoes":"Informações complementares","rt":"Responsável técnico","formacao":"Formação","crea":"CREA/CAU","cpfMat":"CPF/Matrícula","empresa":"Empresa","cnpj":"CNPJ","repLegal":"Representante legal","cpfRep":"CPF representante legal","local":"Local","dataEmissao":"Data de emissão","Garantia":"Locação","Ocupado":"Desocupado","Residencial":"Comercial/Institucional","Alvenaria":"Gesso","Cimentado":"Cerâmica Comercial","Abaixo":"Igual ou Acima","latHem":"Latitude - Hemisfério","Sul":"Norte","latGraus":"Latitude - Graus","latMin":"Latitude - Minutos","latSeg":"Latitude - Segundos","lonGraus":"Longitude Oeste - Graus","lonMin":"Longitude Oeste - Minutos","lonSeg":"Longitude Oeste - Segundos","Lojas":"Sala(s)"},"isolada":{"modeloNo":"OS nº","versao":"Versão","sigilo":"Grau de sigilo","unidadeDemandante":"Unidade demandante","contrato":"Número do contrato","categoria":"Categoria","Apartamento":"Sala comercial","uf":"UF","municipio":"Município do imóvel","distrito":"Distrito / Localidade / Cidade","bairro":"Bairro","endereco":"Endereço do imóvel","cadMunicipal":"Cadastro Municipal","cep":"CEP","lat":"Latitude","lon":"Longitude","datum":"Datum","finalidade":"Finalidade","objetivo":"Objetivo","interessado":"Interessado","pressupostos":"Pressupostos, ressalvas e fatores limitantes","infraUrbana":"Infraestrutura urbana","servicos":"Serviços públicos e comunitários","padraoRegiao":"Padrão das edificações na região","usosLogradouro":"Usos predominantes no logradouro","viaAcesso":"Via de acesso ao endereço","contextoUrbano":"Região no contexto urbano","influVal":"Influências valorizantes","influDes":"Influências desvalorizantes","vistoria":"Vistoria","dataVistoria":"Data da vistoria","uso":"Uso da unidade","ocupacao":"Ocupação","posicaoFisica":"Posição física","andar":"Andar","qtdAndar":"Qtd. unidades no andar","orientacao":"Orientação solar","vista":"Vista","pavUnidade":"Nº pavimentos da unidade","cobertura":"Unidade cobertura?","condominio":"Taxa de condomínio","fracao":"Fração ideal","paredes":"Paredes","pisosSecos":"Pisos secos","pisosMolhados":"Pisos molhados","paredesMolhadas":"Paredes molhadas","padraoUnidade":"Padrão de acabamento","conservacaoUnidade":"Estado de conservação","divisao":"Divisão interna","equipamentos":"Equipamentos da unidade / empreendimento","avPriv":"Averbada privativa unidade","avDesc":"Averbada privativa descontínua","avCom":"Averbada comum","navPriv":"Não averbada privativa unidade","navDesc":"Não averbada privativa descontínua","navCom":"Não averbada comum","vcLivre":"Vagas cobertas livres","vcBloq":"Vagas cobertas bloqueadas","vdLivre":"Vagas descobertas livres","vdBloq":"Vagas descobertas bloqueadas","nPredios":"Nº de prédios","totalUnidades":"Total de unidades","ocupTerreno":"Ocupação do térreo","padraoEmp":"Padrão do Empreendimento","infraEmp":"Infraestrutura","conservacaoEmp":"Estado de conservação","areaTerreno":"Área (m²)","testada":"Testada (m)","posicaoTerreno":"Posição","cota":"Cota/Greide","cercamento":"Cercamento","cercaFrente":"Cercamento Frente","cercaLF":"Cercamento Laterais/Fundos","controle":"Controle de Acesso","vicios":"Vícios de construção graves","danos":"Outros danos graves","estabilidade":"Estabilidade e solidez","habitabilidade":"Condições de habitabilidade","garantia":"Possibilidade de aceitação como garantia","conformidade":"Conformidade com a documentação","reqGerais":"Requisitos gerais não atendidos","reqFgts":"Requisitos FGTS/MCMV não atendidos","justGarantia":"Justificativa da negativa","performance":"Performance percebida","ofertas":"Nível de ofertas","liquidez":"Liquidez","metodo":"Método","fundamentacao":"Grau de fundamentação","precisao":"Grau de precisão","situacao":"Situação considerada","tipoValor":"Tipo de valor determinado","dataRef":"Data de referência","areaRef":"Área de referência","valorUnit":"Valor unitário","valorAvaliacao":"Valor de avaliação","valorExtenso":"Valor por extenso","valorMin":"Valor mínimo admissível","valorMax":"Valor máximo admissível","equacao":"Equação / modelo de regressão","matriculaCadastro":"Matrícula da unidade","documentos":"Documentos referentes ao imóvel e/ou trabalho","informacoes":"Informações complementares","rt":"Responsável técnico","formacao":"Formação","crea":"CREA/CAU","cpfMat":"CPF/Matrícula","empresa":"Empresa","cnpj":"CNPJ","repLegal":"Representante legal","cpfRep":"CPF representante legal","local":"Local","dataEmissao":"Data de emissão","Garantia":"Locação","Ocupado":"Desocupado","Residencial":"Comercial/Institucional","Alvenaria":"Gesso","Cimentado":"Cerâmica Comercial","Abaixo":"Igual ou Acima","latHem":"Latitude - Hemisfério","Sul":"Norte","latGraus":"Latitude - Graus","latMin":"Latitude - Minutos","latSeg":"Latitude - Segundos","lonGraus":"Longitude Oeste - Graus","lonMin":"Longitude Oeste - Minutos","lonSeg":"Longitude Oeste - Segundos","Lojas":"Sala(s)","Isolado":"Isolado (parte de empreend. não condominial)","Isolada":"Justaposta","Quadrado":"Retangular","Plano":"Aclive para o Fundo","ed_insercao":"Implantação/Inserção","ed_uso":"Uso","ed_teto":"Teto","ed_cobertura":"Cobertura","ed_paredes":"Paredes externas","fachada":"Fachada principal","demaisFachadas":"Demais fachadas","esquadrias":"Esquadrias fachada principal","demaisEsquadrias":"Demais esquadrias","ed_idade":"Idade estimada","uic_pavimentos":"Pavimentos da Unidade","ed_localizacao":"Locação no terreno","ed_vista":"Vista panorâmica","ed_orientacao":"Orientação solar","uic_vagas":"Vagas de Garagem Definidas","ed_armarios":"Compartimentos com armários","ed_saloes":"Salões de lazer","uic_area_av":"Áreas de Construção Averbadas (m²)","uic_area_nav":"Áreas de Construção não Averbadas (m²)","ter_unidade_area":"Área (m²)","ter_unidade_testada":"Testada (m)","ter_unidade_profundidade":"Profundidade equivalente (m)","ter_unidade_posicao":"Posição","ter_unidade_greide":"Cota/Greide","ter_unidade_formato":"Formato aproximado","ter_unidade_inclinacao":"Inclinação","ter_unidade_cercamento":"Cercamento","ter_unidade_frente":"Cercamento frente","ter_unidade_laterais":"Cercamento laterais/fundos","ter_unidade_vocacao":"Vocação principal","ter_unidade_lados":"Lados do terreno","Sim":"Não","Casa":"Village","vagasCob":"Total Cobertas","vagasDesc":"Total Descobertas","ed_total_vagas":"Total","ed_total_averbada":"Total Averbada","ed_total_nao_averbada":"Total Não Averbada","ed_total_priv":"Privativa Unidade","ed_total_desc":"Privativa Descontínua","ed_total_com":"Comuns","ed_total_construida":"Total Construída"}};
  const MULTI = ['infraUrbana', 'servicos', 'usosLogradouro', 'ocupTerreno', 'ocupacaoTerreo', 'infraEmp', 'equipamentos', 'influVal', 'influDes'];
  const TEXTO_LIVRE = ['informacoes', 'documentos', 'situacao', 'pressupostos', 'endereco', 'divisao', 'justGarantia', 'reqGerais', 'reqFgts'];
  function naoAtestados(ficha, st) {
    const rot = ROTULOS[ficha] || {}; const out = [];
    for (const k of Object.keys(rot)) {
      if (TEXTO_LIVRE.includes(k)) continue;
      const v = st[k]; if (typeof v !== 'string' || !v) continue;
      const itens = MULTI.includes(k) ? v.split(/,\s*(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/) : [v];
      if (itens.some(x => /^outr[oa]s\b/i.test(x.trim()))) out.push(rot[k] + ' : Não atestado');
    }
    return out;
  }

  // Opções da LAI, literais de LAI_ConstrIndiv_contigencia.html (tests/lai_teste.py, no projeto dos agentes, compara as duas)
  const OPC_LAI = {};
  [
    ["finalidade", ["Aquisição de terreno e construção", "Construção em terreno próprio"]],
    ["destinacao", ["Residencial", "Comercial/Industrial", "Misto", "Outro"]],
    ["categoria", ["Casa", "Village", "Shopping", "Galpão", "Galpão Industrial", "Loja Prédio", "Prédio", "Loja Galpão", "Outros Vide Inform. Complem"]],
    ["datum", ["SIRGAS 2000", "WGS 84", "SAD 69"]],
    ["tipoVistoria", ["Interna e Externa", "Somente Externa", "Não realizada", "Somente Terreno", "Outros"]],
    ["usosLogradouro", ["Residencial Unifamiliar", "Residencial Multifamiliar", "Comercial", "Industrial", "Institucional", "Outros Vide Inform. Complem"]],
    ["infraUrbana", ["Esgoto Sanitário", "Energia Elétrica", "Água Potável", "Telefone", "Pavimentação", "Esgoto Pluvial", "Gás Canalizado", "Iluminação Pública"]],
    ["servicos", ["Coleta de Lixo", "Transporte Coletivo", "Comércio", "Rede Bancária", "Educação", "Saúde", "Segurança", "Outros Vide Inform. Complem"]],
    ["padraoRegiao padraoAcab", ["Alto (superior, luxo)", "Alto (por predominância)", "Normal (c/ aspectos de alto)", "Normal (forte predominância)", "Normal (c/ aspectos de baixo)", "Baixo", "Mínimo"]],
    ["influVal", ["Sem Destaque", "Shopping", "Comércio", "Orla", "Estação de Metrô/Trem", "Indústria", "Parques", "Clubes", "Empreendimentos", "Outros Vide Inform. Complem"]],
    ["influDes", ["Sem Destaque", "Área de Desmoronamento", "Aterro/Lixão", "Estação de Tratamento de Esgoto", "Subhabitação", "Torre Telefonia ou Energia", "Empreendimento", "Indústria", "Área Inundável", "Presídios", "Feira Livre", "Outros Vide Inform. Complem"]],
    ["viaAcesso", ["Arterial ou Principal", "Coletora ou Secundária", "Local", "Rodovia", "Vicinal", "Outros Vide Inform. Complem"]],
    ["contextoUrbano", ["Região Central", "Região não Central", "Ocupação Periférica/Suburbana", "Não Inserido na Malha", "Outros Vide Inform. Complem"]],
    ["paredes", ["Alvenaria", "Gesso", "Madeira", "Concreto", "Aço", "Outros"]],
    ["montagemParedes", ["Pré-Moldada no canteiro", "Pré-fabricada industrializada", "Executada in loco"]],
    ["regime", ["Autoconstrução", "Administração", "Empreitada Global", "Mutirão", "Outros Vide Inform. Complem"]],
    ["optSelo", ["Sim", "Não", "Não se aplica"]],
    ["sistema", ["Convencional", "Não convencional", "Inovador"]],
    ["parEstrut formasInc obrasPre orcAprov", ["Sim", "Não"]],
    ["tipoFormas", ["Madeira", "EPS", "Aço", "Alumínio"]],
    ["pisosSecos pisosMolhados paredesMolhadas", ["Outros Vide Inform. Complem", "Cimentado", "Cerâmica Comercial", "São Tomé", "Emborrachado", "Granita", "Formicado", "Porcelanato 2ª", "Flutuante", "Granito/Mármore 2ª", "Cerâmica Extra", "Ardósia", "Vinílico", "Madeira", "Granito/Mármore 1ª", "Porcelanato 1ª"]],
    ["orientacao vista", ["Favorável", "Desfavorável", "Sem Influência"]],
    ["implantacao", ["Isolado", "Isolado (parte de empreend. não condominial)", "Condomínio"]],
    ["esqPrincipal demaisEsq", ["Alumínio", "Ferro", "Vidro Temperado", "PVC", "Madeira", "Outros Vide Inform. Complem"]],
    ["fachada demaisFachadas", ["Sem Revestimento", "Cimentado", "Pintura/Textura", "Grafiato", "Cerâmica de Baixa Qualidade", "Ardósia ou Compatível", "Cobogó", "Vulcanizado ou Formicado", "Granita ou Compatível", "Concreto Aparente", "Cerâmica de Boa Qualidade", "Porcelanato", "Madeira ou Emadeirado", "Granito ou Compatível", "Mármore ou Compatível", "Alumínio Composto", "Pele de Vidro", "Pastilha", "Outros Vide Inform. Complem"]],
    ["teto", ["Outros, Vide Inform. Compl", "Telhado aparente", "Forro de PVC", "Forro de gesso", "Forro de aglomerado", "Forro de madeira", "Forro metálico", "Forro outros", "Laje"]],
    ["cobertura", ["Outros, Vide Inform. Compl", "Telha de fibrocimento, sem laje", "Telha metálica, sem laje", "Telha de barro, sem laje", "Telha de concreto, sem laje", "Telha de fibrocimento, com laje", "Telha metálica, com laje", "Telha de barro, com laje", "Telha de concreto, com laje", "Laje impermeabilizada"]],
    ["equipamentos", ["Aquecimento Solar", "Armários Embutidos", "Ar Condicionado", "Campo de Futebol/Golfe", "Equipamento de Segurança", "Espaço com Churrasqueira", "Espaço c/ Churrasqueira Privativo", "Gerador", "Lareira", "Rede Interna de Gás", "Mini-Quadra Esportiva", "Piscina", "Piscina Privativa", "Playground", "Poço Artesiano", "Portaria e/ou Guarita", "Salão de Festas", "Outros Salões de Lazer", "Sauna / Ofurô / Hidromassagem", "Sauna / Ofurô / Hidromassagem Privativa", "Quadra de Tênis", "Quadra Poliesportiva", "Central Aquecimento de Água", "Pilotis", "Outros, Vide Inform. Compl.", "Não Possui Equipamentos"]],
    ["tPosicao", ["Meio de Quadra", "Esquina", "Isolado", "Outros, Vide Inform. Compl."]],
    ["tCota", ["Abaixo", "Igual ou Acima", "Outros, Vide Inform. Compl."]],
    ["tFormato", ["Quadrado", "Retangular", "Triangular", "Trapezoidal", "Irregular", "Outras, Vide Inform. Compl."]],
    ["tInclinacao", ["Plano", "Aclive para o Fundo", "Declive para o Fundo"]],
    ["tCerc", ["Não Possui", "Parcial", "Total"]],
    ["tCercF tCercLF", ["Sem Cercamento", "Arame", "Tela", "Gradil", "Muro", "Outros, Vide Inform. Compl."]],
    ["tVocacao", ["Residência Unifamiliar", "Residência Multifamiliar", "Comercial", "Institucional", "Industrial", "Outros, Vide Inform. Compl."]],
    ["metodoP metodoT", ["Comparativo de Dados", "Involutivo", "Renda", "Evolutivo", "Quantificação de Custo", "Comparativo de Custo", "Outros, Vide Inform. Compl."]],
    ["precisaoP fundP precisaoT fundT", ["Grau I", "Grau II", "Grau III", "Não Classificável"]],
    ["perfP perfT", ["Aparentemente Aquecido", "Sem Destaque", "Aparentemente Recessivo"]],
    ["ofertasP ofertasT", ["Aparentemente Alto", "Sem Destaque", "Aparentemente Baixo"]],
    ["liqP liqT", ["Provavelmente Alta", "Sem Destaque", "Provavelmente Baixa"]]
  ].forEach(([ids, op]) => ids.split(' ').forEach(id => { OPC_LAI[id] = op; }));
  const CLASSIF_LAI = {"Convencional": ["Aço estrutural e blocos de vedação", "Alvenaria estrutural", "Estrutura de concreto e blocos de vedação", "Paredes de concreto NBR 16055/16475", "Estrutura de Madeira e blocos de vedação", "Light Steel Framing - ABNT NBR 16970", "Light Wood Frame NBR nº 16936", "Adobe NBR 16.814"], "Não convencional": ["Painel de vedação pré-fabricado leve modular NBR nº 17073"], "Inovador": ["Madeira (componente de vedação)", "Outros, vide informacoes complementares", "Parede moldada no local com componente de EPS", "Parede com blocos de EPS"]};
  const MERCADO_LAI = [['metodo', 'metodoEspecificacao'], ['perf', 'performancePercebida'], ['ofertas', 'nivelOferta'], ['liq', 'liquidezInferida']];

  // B438: arquivos só de um dos modelos (_Casa ou _Terreno); o que não é de modelo nenhum continua
  const FINAIS_LAI = { Casa: /[\s_-]casas?\.\w+$/i, Terreno: /[\s_-](terreno|lote)s?\.\w+$/i };
  function arquivosDoModelo(arqs, modelo) {
    const r = {};
    Object.keys(arqs).forEach(p => { if (!/^04[^/]*\/[^/]*(esumo|Relat)[^/]*\.rtf$/i.test(p) || FINAIS_LAI[modelo].test(p)) r[p] = arqs[p]; });
    return r;
  }

  function montarLai(V, d, comuns, R, atividade, pend, conf, semReqLai, ctx) {
    const { pci, terreno, e3T } = ctx;
    const st = {};
    const branco = [];
    // só entra opção que existe na lista da LAI; o resto fica em branco e vira aviso
    const escolher = (id, v, rotulo) => {
      const t = s(v); if (!t) return '';
      const op = OPC_LAI[id], o = op.find(x => x === t) || op.find(x => norm(x) === norm(t)) || (/^outr[oa]s/i.test(t) ? op.find(x => /^Outr[oa]s/.test(x)) : '');
      if (!o) pend.push(`LAI: ${rotulo} "${t}" não existe na lista da LAI. Escolha a opção na ficha.`);
      return o || '';
    };
    const varios = (id, l, rotulo) => (l || []).map(x => escolher(id, x, rotulo)).filter(Boolean);
    const dec = v => { const n = numBR(v); return Number.isFinite(n) ? String(n) : ''; };

    const endBase = conf._logradouro ? conf._logradouro + (conf._numero ? ', ' + conf._numero : '') : s(conf['Endereço']);
    const mNum = endBase.match(/,\s*(\S+)\s*$/);
    Object.assign(st, {
      sigilo: '#INTERNO.CAIXA', versao: '1',
      finalidade: atividade === 'B438' ? 'Aquisição de terreno e construção' : 'Construção em terreno próprio',
      numAS: comuns.modeloNo, categoria: /casa|sobrado/i.test(V.tipologia) ? 'Casa' : '',
      cep: comuns.cep, uf: comuns.uf, municipio: comuns.municipio, bairro: comuns.bairro,
      logradouro: titulo(endBase.replace(/,\s*\S+\s*$/, '')), numero: mNum ? mNum[1] : '',
      quadra: s(ctx.p1('quadra')), lote: s(ctx.p1('lote')),
      tipoVistoria: escolher('tipoVistoria', d.tipoVistoria, 'tipo de vistoria'), dataVistoria: s(d.dataVistoria),
      usosLogradouro: varios('usosLogradouro', R.usosPredominantes, 'uso predominante'), infraUrbana: varios('infraUrbana', R.infraestrutura, 'infraestrutura'), servicos: varios('servicos', R.servicos, 'serviço'),
      padraoRegiao: escolher('padraoRegiao', R.padraoRegiao, 'padrão da região'), viaAcesso: escolher('viaAcesso', R.viaAcesso, 'via de acesso'), contextoUrbano: escolher('contextoUrbano', R.contextoUrbano, 'contexto urbano'),
      influVal: escolher('influVal', R.valorizantes, 'influência valorizante'), influDes: escolher('influDes', R.desvalorizantes, 'influência desvalorizante'),
      padraoAcab: escolher('padraoAcab', d.padraoAcabamento, 'padrão de acabamento'), paredes: escolher('paredes', d.paredesExternas || d.paredesInternas, 'paredes'),
      orientacao: escolher('orientacao', d.orientacao, 'orientação'), vista: escolher('vista', d.vista, 'vista'), implantacao: escolher('implantacao', d.insercao, 'inserção'),
      vagasCob: s(d.vagasCobertas), vagasDesc: s(d.vagasDescobertas),
      nSubsolos: s(d.pavSubsolo), nTerreos: s(d.pavTerreo), nMezaninos: s(d.pavMezanino), nSobrelojas: s(d.pavSobreloja), nPavOutros: s(d.pavSuperiores), nCoberturas: s(d.pavCobertura),
      fachada: escolher('fachada', d.fachadaPrincipal, 'fachada principal'), demaisFachadas: escolher('demaisFachadas', d.fachadaDemais, 'demais fachadas'),
      teto: escolher('teto', d.teto, 'teto'), cobertura: escolher('cobertura', d.cobertura, 'cobertura'),
      equipamentos: varios('equipamentos', equipParaFicha(V.equipamentos, OPC_LAI.equipamentos), 'equipamento'),
      tPosicao: escolher('tPosicao', d.terrenoPosicao, 'posição do terreno'), tCota: escolher('tCota', d.terrenoCota, 'cota'), tFormato: escolher('tFormato', d.terrenoFormato, 'formato'), tInclinacao: escolher('tInclinacao', d.terrenoInclinacao, 'inclinação'),
      tCerc: escolher('tCerc', d.terrenoCercamento, 'cercamento'), tVocacao: escolher('tVocacao', d.terrenoVocacao, 'vocação'),
      tArea: terreno(d.terrenoArea, 'terreno_area', 'área do terreno'), tTestada: terreno(d.terrenoTestada, 'terreno_testada', 'testada'), tLados: s(d.terrenoLados),
      dataRef: s(d.dataVistoria),
      reqMin: semReqLai ? 'Sim, Atendeu' : '',
      garantia: '',
      distrito: comuns.municipio, lat: comuns.lat || '', lon: comuns.lon || '', datum: escolher('datum', comuns.datum, 'datum'),
      muCnm: comuns.matCNM, muNum: comuns.matNumero, muOf: comuns.matOficio, muUf: comuns.matUF, muCom: comuns.matComarca, muData: comuns.matData,
      relacao: '',
      rt: comuns.rt, formacao: comuns.formacao, crea: comuns.crea, cpfMat: comuns.cpfMat, empresa: comuns.empresa, cnpj: comuns.cnpj, repLegal: comuns.repLegal, cpfRep: comuns.cpfRep,
      dataEmissao: comuns.dataEmissao
    });
    if (st.tCerc && st.tCerc !== 'Não Possui') { st.tCercF = escolher('tCercF', d.terrenoCercFrente, 'cercamento da frente'); st.tCercLF = escolher('tCercLF', d.terrenoCercLateral, 'cercamento lateral'); }
    if (st.equipamentos.includes('Armários Embutidos')) st.eqArmQtd = s(d.armariosComodos);
    if (st.equipamentos.includes('Outros Salões de Lazer')) st.eqSaloesQtd = s(d.outrosSaloesQtd);
    COMODOS_LAI.forEach(([k, id]) => { const v = int(d[k]); if (v) st[id] = String(v); });

    // bloco "LAI" do formulário; em branco, o que a PCI diz sem interpretação (sempre com aviso)
    const daPci = [], P = pci || {}, M = P.memorial || {}, semPci = [];
    // casa a construir: pisos, paredes molhadas e esquadrias são os da PCI; o formulário de B437/B438 não pergunta mais
    [['pisosSecos', M.piso_seco, d.pisoSecas, 'piso das áreas secas'], ['pisosMolhados', M.piso_molhado, d.pisosMolhadas, 'piso das áreas molhadas'], ['paredesMolhadas', M.parede_molhada, d.paredesMolhadas, 'paredes das áreas molhadas'],
      ['esqPrincipal', M.esquadria_externa, d.esquadriasPrincipal, 'esquadria principal (externas da PCI)'], ['demaisEsq', M.esquadria_interna, d.esquadriasDemais, 'demais esquadrias (internas da PCI)']].forEach(([id, vP, vF, rotulo]) => {
      st[id] = escolher(id, vP, rotulo);
      if (st[id]) { daPci.push(rotulo + ': ' + st[id]); if (s(vF) && norm(vF) !== norm(st[id])) pend.push(`LAI: ${rotulo}: a PCI diz "${st[id]}" e o formulário, "${s(vF)}". Usei a PCI.`); }
      else if (!vP) { st[id] = escolher(id, vF, rotulo); if (!st[id]) semPci.push(rotulo); }
    });
    const memo = [['cobertura', M.cobertura], ['teto', M.teto], ['paredes', M.paredes], ['fachada', M.fachada], ['padrão', M.padrao]].filter(x => x[1]);
    if (memo.length) pend.push('PCI, memorial: ' + memo.map(([r, v]) => r + ' "' + v + '"').join(', ') + '. A LAI usa outras opções: compare com o que veio do formulário.');
    const doForm = new Set(['obrasPre', 'regime', 'orcAprov', 'metodoT', 'perfT', 'ofertasT', 'liqT']);   // o que o formulário pergunta; o resto é da PCI
    const resp = (id, rotulo, v2) => {
      const v = escolher(id, d['lai_' + id], rotulo); if (v) return v;
      const p = v2 ? escolher(id, v2, rotulo) : ''; if (p) daPci.push(rotulo + ': ' + p); else (doForm.has(id) ? branco : semPci).push(rotulo);
      return p;
    };
    const texto = (id, rotulo) => { const v = s(d['lai_' + id]); if (!v && rotulo) branco.push(rotulo); return v; };
    const pre = P.pre_executado;
    st.obrasPre = resp('obrasPre', 'obras pré-executadas', pre == null ? '' : pre > 0 ? 'Sim' : 'Não');
    if (pre != null && st.obrasPre !== (pre > 0 ? 'Sim' : 'Não')) pend.push(`LAI: obras pré-executadas: o formulário diz "${st.obrasPre}" e a PCI, ${fmtBR(pre)}%. Usei o formulário.`);
    if (st.obrasPre === 'Sim') { st.pctPre = dec(d.lai_pctPre) || (pre > 0 ? String(pre) : ''); if (!st.pctPre) branco.push('% de obra pré-executada'); st.benfPre = texto('benfPre', 'descrição das obras pré-executadas'); }
    st.montagemParedes = resp('montagemParedes', 'montagem das paredes', P.montagem);
    st.regime = resp('regime', 'regime de construção');
    st.destinacao = resp('destinacao', 'destinação', P.destinacao);
    st.optSelo = resp('optSelo', 'opção pelo Selo Casa Azul', P.selo);
    st.sistema = resp('sistema', 'sistema construtivo', P.sistema);
    const cl = CLASSIF_LAI[st.sistema] || [], cF = s(d.lai_classSistema), cP = s(d.lai_sistema) ? '' : s(P.classificacao);
    st.classSistema = cl.includes(cF) ? cF : cl.includes(cP) ? cP : '';
    if (!st.classSistema) semPci.push('classificação do sistema construtivo'); else if (st.classSistema !== cF) daPci.push('classificação: ' + cP);
    st.parEstrut = resp('parEstrut', 'paredes com função estrutural', P.paredes_estruturais);
    st.formasInc = resp('formasInc', 'formas incorporadas', P.formas_incorporadas);
    if (st.formasInc === 'Sim') st.tipoFormas = resp('tipoFormas', 'tipo de formas', P.tipo_formas);
    st.datec = texto('datec'); st.detDatec = texto('detDatec'); st.normaAbnt = texto('normaAbnt') || s(P.norma_abnt);
    if (st.normaAbnt && !s(d.lai_normaAbnt)) daPci.push('norma ABNT: ' + st.normaAbnt);
    st.especSistema = texto('especSistema') || s(P.espec_sistema);
    if (!st.especSistema) semPci.push('especificação do sistema construtivo'); else if (!s(d.lai_especSistema)) daPci.push('especificação do sistema construtivo');
    if (st.sistema === 'Inovador' && !st.datec) semPci.push('nº e detentor do DATec');
    if (P.alvara) { st.alvara = P.alvara; if (P.alvara === 'Sim' && P.alvara_validade) st.alvaraVal = P.alvara_validade; daPci.push('alvará apresentado: ' + P.alvara); }
    if (P.art_execucao) { st.artExec = P.art_execucao; daPci.push('ART de execução apresentada: ' + P.art_execucao); }
    st.divOutros = texto('divOutros');
    st.tPermeavel = dec(d.lai_tPermeavel);
    if (!st.tPermeavel && P.area_permeavel) { st.tPermeavel = String(P.area_permeavel); daPci.push('área permeável: ' + fmtBR(P.area_permeavel) + ' m²'); }
    if (!st.tPermeavel) semPci.push('área permeável');
    if (st.optSelo === 'Sim' && !s(d.lai_optSelo)) pend.push('LAI: a PCI marca optante pelo Selo Casa Azul. Marque Sim no formulário de vistoria e responda os 16 critérios.');
    if (st.optSelo === 'Sim') for (let i = 0; i < 16; i++) { st['selo' + i] = (d['lai_selo' + i] || []).slice(); st['seloObs' + i] = s(d['lai_seloObs' + i]); }

    // orçamento, prazo e cronograma: só quando as contas da PCI fecham (contingencia/pci.py)
    if (pci && pci.proponente) { st.proponente = s(pci.proponente); daPci.push('proponente'); }
    if (pci && Array.isArray(pci.custos)) {
      pci.custos.forEach((v, i) => { if (v != null) st['orc' + i] = String(v); });
      daPci.push('os 20 serviços do orçamento, total R$ ' + fmtBR(pci.custo_total));
      if (pci.bdi != null) { st.bdi = String(pci.bdi); daPci.push('BDI ' + fmtBR(pci.bdi) + '%'); }
    } else pend.push('LAI: orçamento em branco. ' + (pci ? 'A leitura da PCI não fechou com o total: preencha pela PCI.' : 'A PCI não foi lida (é lida no Mac, pela Central).'));
    if (pci && pci.prazo) { st.prazo = String(pci.prazo); daPci.push('prazo: ' + pci.prazo + ' meses'); }
    if (pci && Array.isArray(pci.parcelas)) { pci.parcelas.forEach((v, i) => { st['cron' + (i + 1)] = String(v); }); daPci.push('cronograma proposto (' + pci.parcelas.length + ' parcelas)'); }
    if (pci && pci.area_coberta) {
      if (st.obrasPre === 'Não') { st.rAcCP = String(pci.area_coberta); if (pci.area_acessoria) st.rAcAC = String(pci.area_acessoria); daPci.push('áreas a construir: ' + fmtBR(pci.area_coberta) + ' m² e acessória ' + fmtBR(pci.area_acessoria || 0) + ' m²'); }
      else pend.push(`LAI: áreas em branco. A PCI traz ${fmtBR(pci.area_coberta)} m² de área coberta padrão e ${fmtBR(pci.area_acessoria || 0)} m² de acessória: falta separar o que já existe do que será construído.`);
    } else pend.push('LAI: áreas existentes e a construir em branco: preencha pelo projeto.');
    (P.avisos || []).forEach(x => pend.push('PCI: ' + x));
    if (P.finalidade && atividade === 'B438' && /pr[óo]prio/i.test(P.finalidade)) pend.push(`PCI: a finalidade diz "${P.finalidade}", mas a atividade B438 é aquisição de terreno e construção. Confira.`);
    st.orcAprov = resp('orcAprov', 'orçamento aprovado');
    if (st.orcAprov === 'Não') st.orcJust = texto('orcJust', 'justificativa do orçamento');

    // avaliação: Imóvel Pronto (P) e Terreno (T), cada um com o seu modelo e a sua decisão
    MERCADO_LAI.forEach(([id, k]) => { st[id + 'P'] = escolher(id + 'P', d[k], 'avaliação do imóvel pronto'); st[id + 'T'] = resp(id + 'T', { metodo: 'método', perf: 'desempenho', ofertas: 'oferta', liq: 'liquidez' }[id] + ' do terreno'); });
    st.avGlobal = comuns.valorAvaliacao; st.eqPronto = comuns.equacao;
    st.fundP = escolher('fundP', comuns.fundamentacao, 'fundamentação'); st.precisaoP = escolher('precisaoP', comuns.precisao, 'precisão');
    const num = v => v === undefined || v === null ? '' : String(v);
    st.informacoes = comuns.informacoes;
    if (e3T) {
      const t = e3T.campos;
      st.atValor = num(t.valor); st.eqTerreno = s(t.equacao);
      st.fundT = escolher('fundT', t.fundamentacao, 'fundamentação do terreno'); st.precisaoT = escolher('precisaoT', t.precisao, 'precisão do terreno');
      const so = (e3T.info.blocos || []).filter(b => !(ctx.blocosP || []).includes(b));
      st.informacoes = ['IMÓVEL PRONTO', comuns.informacoes, so.length ? 'TERRENO' : '', ...so].filter(Boolean).join('\n\n');
    } else pend.push('LAI: avaliação do terreno em branco (só há um modelo nesta OS).');
    if (st.informacoes.length > 3600) pend.push(`LAI: Informações Complementares com ${st.informacoes.length} caracteres; o campo aceita 3.600. Encurte na ficha.`);
    [['eqPronto', 'do imóvel pronto'], ['eqTerreno', 'do terreno']].forEach(([k, r]) => { if (s(st[k]).length > 3600) pend.push(`LAI: equação ${r} passa de 3.600 caracteres.`); });
    if (atividade === 'B438') pend.push('LAI: "Valor de Compra e Venda do Terreno" em branco.' + (P.valor_terreno ? ` A PCI propõe R$ ${fmtBR(P.valor_terreno)} para o terreno.` : '') + ' Confira no contrato ou na opção de compra: o menor entre ele e a avaliação do terreno entra no Custo Global da Operação.');
    else if (!st.atValor) pend.push('LAI: "Valor de Avaliação do Terreno" em branco, e ele entra no Custo Global da Operação.' + (P.valor_terreno ? ` A PCI informa R$ ${fmtBR(P.valor_terreno)} para o terreno.` : '') + ' Digite o valor avaliado ou atribuído na ficha.');

    if (daPci.length) pend.push('LAI: veio da PCI, confira: ' + daPci.join('; ') + '.');
    if (P.sistema_texto && !st.classSistema) pend.push('PCI: sistema construtivo "' + P.sistema_texto + '".');
    if (branco.length) pend.push('LAI: sem resposta no bloco da LAI do formulário: ' + branco.join(', ') + '.');
    if (semPci.length) pend.push('LAI: a PCI ' + (pci ? 'não diz (ou não deu para ler)' : 'não foi lida') + ': ' + semPci.join(', ') + '. Preencha na ficha.');
    pend.push('LAI: o Número da AS foi preenchido com o nº da OS. Confira o final.');
    pend.push('LAI: ficam para você: CPF e telefone do proponente, situação, tipo de valor, números do alvará e das ARTs, projetos, matrícula-mãe, aprovação do cronograma e conclusões.');
    pend.push('LAI: casa ainda não construída: confira se acabamento, pisos e esquadrias seguem o projeto.');
    return st;
  }

  root.ImportadorSIMIL = { RE_VISTORIA, escolherVistoria, montarProjeto, rtfParaTexto, lerResumo, lerRelatorio, grauFundamentacao, grauPrecisao, estimativas, cheio, extenso, adjudicado, FICHAS, gpsDoJpeg, coordenadas, OPC_LAI, CLASSIF_LAI, LAI_DOIS_MODELOS: true };
})(typeof window !== 'undefined' ? window : globalThis);
