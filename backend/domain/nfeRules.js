'use strict';

/**
 * domain/nfeRules.js
 * Monta o payload NF-e (mod 55) para o nfewizard-io v1.0.4.
 *
 * Estrutura esperada pela lib:
 *   { infNFe: { ide, emit: { CNPJCPF }, dest: { CNPJCPF }, det[], total, transp, pag } }
 *
 * - emit.CNPJCPF e dest.CNPJCPF: a lib valida e converte para CNPJ/CPF internamente.
 * - ide.tpAmb: number (1=producao, 2=homologacao).
 * - ide.dhEmi: horario de Brasilia no formato 2006-01-02T15:04:05-03:00.
 * - ICMSSN400 nao existe no schema — usar ICMSSN102 para CSOSN 400.
 * - PIS/COFINS Simples Nacional: PISNT/COFINSNT com CST 07.
 */

// Mapeia forma de pagamento da OS para tPag da NF-e
function mapTpPag(pagamento) {
  const p = String(pagamento || '').trim();
  const mapa = {
    'Dinheiro':        '01',
    'Cheque':          '02',
    'Credito':         '03',
    'Cartão Crédito':  '03',
    'Cartao Credito':  '03',
    'Cartão de Crédito':'03',
    'Cartao de Credito':'03',
    'Debito':          '04',
    'Cartão Débito':   '04',
    'Cartao Debito':   '04',
    'Cartão de Débito': '04',
    'Cartao de Debito': '04',
    'CreditoLoja':     '05',
    'Crédito Loja':    '05',
    'Credito Loja':    '05',
    'Vale Alimentação':'10',
    'Vale Refeição':   '11',
    'Vale Presente':   '12',
    'Vale Combustível':'13',
    'Boleto':          '15',
    'Pix':             '17',
    'Transferência':   '17',
    'Transferencia':   '17',
    'Sem Pagamento':   '90',
  };
  return mapa[p] || '01';
}

const COD_MUNICIPIO_IPATINGA = '3131307';
const MAX_INF_CPL = 5000;

function sanitizarTextoXml(value, max = 120, { lineSeparator = ' ' } = {}) {
  if (value === null || value === undefined) return '';
  const mapeado = String(value)
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2026/g, '...');

  // TString do XSD da NF-e ([!-ÿ]{1}[ -ÿ]{0,}[!-ÿ]{1}|[!-ÿ]{1}) nao aceita quebras de linha, tabs ou chars > U+00FF.
  const linhas = mapeado
    .split(/\r\n|\r|\n/)
    .map((linha) => linha
      .replace(/[\u0000-\u001F\u007F-\u009F\u0100-\uFFFF]/g, ' ')
      .replace(/[ ]{2,}/g, ' ')
      .trim())
    .filter(Boolean);

  const joined = linhas.join(lineSeparator).replace(/[ ]{2,}/g, ' ').trim();
  return joined.slice(0, max).trim();
}

function normalizarInformacoesComplementares(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .trim()
    .slice(0, MAX_INF_CPL);
}

function montarEnderecoDest(cliente) {
  if (!cliente?.logradouro) return null;
  return {
    xLgr:    sanitizarTextoXml(cliente.logradouro, 60).toUpperCase(),
    nro:     sanitizarTextoXml(cliente.c_numero || cliente.numero || 'S/N', 60).toUpperCase() || 'S/N',
    xBairro: sanitizarTextoXml(cliente.bairro || 'CENTRO', 60).toUpperCase() || 'CENTRO',
    cMun:    cliente.cod_municipio || COD_MUNICIPIO_IPATINGA,
    xMun:    sanitizarTextoXml(cliente.cidade || 'IPATINGA', 60).toUpperCase() || 'IPATINGA',
    UF:      sanitizarTextoXml(cliente.uf || 'MG', 2).toUpperCase() || 'MG',
    CEP:     (cliente.cep || '').replace(/\D/g, ''),
    cPais:   '1058',
    xPais:   'BRASIL',
  };
}

function resolverIndIEDest(documento, ie, indIEDestExplicito) {
  // Se o cadastro do cliente tiver um valor explicito ('1', '2' ou '9'), usa direto.
  const valido = new Set(['1', '2', '9']);
  if (valido.has(String(indIEDestExplicito || '').trim())) {
    return String(indIEDestExplicito).trim();
  }

  // CPF (pessoa fisica) => sempre nao contribuinte (9)
  if (documento.length === 11) return '9';

  // CNPJ (pessoa juridica)
  if (documento.length === 14) {
    const ieNorm = ie.toUpperCase();
    if (ie && ieNorm !== 'ISENTO') return '1'; // contribuinte com IE valida
    return '2'; // isento (sem IE ou IE = "ISENTO")
  }

  return '9';
}

function montarDest(cliente) {
  const xNome = sanitizarTextoXml(cliente?.clientenome || cliente?.name || 'CONSUMIDOR FINAL', 60).toUpperCase() || 'CONSUMIDOR FINAL';
  const documento = (cliente?.cpf || '').replace(/\D/g, '');
  const ieRaw = String(cliente?.ie || '').trim();
  const ieDigits = ieRaw.replace(/\D/g, '');
  const indIEDestExplicito = cliente?.ind_ie_dest ?? null;

  if (documento.length === 11 || documento.length === 14) {
    const dest = { CNPJCPF: documento, xNome };
    const endereco = montarEnderecoDest(cliente);
    if (endereco) dest.enderDest = endereco;

    dest.indIEDest = resolverIndIEDest(documento, ieRaw, indIEDestExplicito);

    // Inclui IE no XML apenas quando ha contribuinte com IE (indIEDest=1)
    if (dest.indIEDest === '1' && ieDigits && ieRaw.toUpperCase() !== 'ISENTO') {
      dest.IE = ieDigits;
    }

    return dest;
  } else {
    // Consumidor final sem CPF/CNPJ valido
    return {
      CNPJCPF:   '11111111111',
      xNome,
      indIEDest: '9',
    };
  }
}

function montarImpostoSimples(item) {
  const csosn = String(item.csosn || '400');

  // Mapeamento CSOSN -> tag XML NF-e (ICMSSN400 nao existe no schema da SEFAZ)
  // 101                    -> ICMSSN101
  // 102, 103, 300, 400     -> ICMSSN102 (tributado sem permissao de credito)
  // 500                    -> ICMSSN500
  // 900                    -> ICMSSN900
  const tagICMS =
    csosn === '101'                              ? 'ICMSSN101' :
    ['102', '103', '300', '400'].includes(csosn) ? 'ICMSSN102' :
    csosn === '500'                              ? 'ICMSSN500' :
    csosn === '900'                              ? 'ICMSSN900' :
    'ICMSSN102';

  return {
    ICMS: {
      [tagICMS]: {
        orig:  String(item.origem_fiscal ?? '0'),
        CSOSN: csosn,
      },
    },
    PIS:    { PISNT:    { CST: '07' } },
    COFINS: { COFINSNT: { CST: '07' } },
  };
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function montarItem(item, desconto = 0) {
  const qtd   = Number(item.quantidade)     || 1;
  const vUnit = Number(item.preco_unitario) || 0;
  const vProd = (qtd * vUnit).toFixed(2);
  const ncm   = (item.ncm  || '49119900').replace(/\D/g, '').padStart(8, '0');
  const cfop  = (item.cfop || '5102').replace(/\D/g, '');
  const vDesc = Math.min(roundMoney(desconto), Number(vProd));

  const uCom = sanitizarTextoXml(item.unidade || 'UN', 6).toUpperCase() || 'UN';
  const prod = {
    cProd:    String(item.produto_id || item.id || '000'),
    cEAN:     'SEM GTIN',
    xProd:    sanitizarTextoXml(item.nome || 'PRODUTO', 120).toUpperCase() || 'PRODUTO',
    NCM:      ncm,
    CFOP:     cfop,
    uCom,
    qCom:     qtd.toFixed(4),
    vUnCom:   vUnit.toFixed(10),
    vProd,
    cEANTrib: 'SEM GTIN',
    uTrib:    uCom,
    qTrib:    qtd.toFixed(4),
    vUnTrib:  vUnit.toFixed(10),
    ...(vDesc > 0 ? { vDesc: vDesc.toFixed(2) } : {}),
    indTot:   '1',
  };

  return {
    prod,
    imposto: montarImpostoSimples(item),
  };
}

function valorProdutoItem(item) {
  return (Number(item.quantidade) || 1) * (Number(item.preco_unitario) || 0);
}

function distribuirDesconto(itens, descontoTotal) {
  const totalProdutos = roundMoney(itens.reduce((acc, item) => acc + valorProdutoItem(item), 0));
  const desconto = Math.min(Math.max(0, roundMoney(descontoTotal)), totalProdutos);
  if (desconto <= 0 || totalProdutos <= 0) return itens.map(() => 0);

  let distribuido = 0;
  return itens.map((item, index) => {
    const vProd = roundMoney(valorProdutoItem(item));
    if (index === itens.length - 1) {
      return Math.min(vProd, roundMoney(desconto - distribuido));
    }
    const descontoItem = Math.min(vProd, roundMoney(desconto * (vProd / totalProdutos)));
    distribuido = roundMoney(distribuido + descontoItem);
    return descontoItem;
  });
}

function descontoDaOrdem(ordem, itens) {
  const informado = Number(ordem.descontovalor || 0);
  if (informado > 0) return informado;

  const totalProdutos = roundMoney(itens.reduce((acc, item) => acc + valorProdutoItem(item), 0));
  const totalOS = roundMoney(Number(ordem.valortotal || 0));
  return totalOS > 0 && totalOS < totalProdutos ? roundMoney(totalProdutos - totalOS) : 0;
}

function calcularTotais(itens, descontoTotal = 0) {
  const vProd = itens.reduce((acc, item) => acc + valorProdutoItem(item), 0);
  const desconto = Math.min(roundMoney(descontoTotal), roundMoney(vProd));
  const v = vProd.toFixed(2);
  const d = desconto.toFixed(2);
  const nf = roundMoney(vProd - desconto).toFixed(2);
  return {
    total: {
      ICMSTot: {
        vBC: '0.00', vICMS: '0.00', vICMSDeson: '0.00',
        vFCP: '0.00', vBCST: '0.00', vST: '0.00',
        vFCPST: '0.00', vFCPSTRet: '0.00',
        vProd: v, vFrete: '0.00', vSeg: '0.00',
        vDesc: d, vII: '0.00', vIPI: '0.00',
        vIPIDevol: '0.00',
        vPIS: '0.00', vCOFINS: '0.00', vOutro: '0.00',
        vNF: nf, vTotTrib: '0.00',
      },
    },
    vNF: nf,
  };
}

function dhEmiBrasilia() {
  // Gera timestamp no horario de Brasilia (UTC-3) sem depender do fuso do servidor
  const now = new Date();
  const brt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return brt.toISOString().replace(/\.\d{3}Z$/, '-03:00');
}

function resolverTpAmb(ambiente) {
  const informado = Number(ambiente);
  if (informado === 1 || informado === 2) return informado;

  const envAmbienteNum = Number(process.env.NFE_AMBIENTE_NUM);
  if (envAmbienteNum === 1 || envAmbienteNum === 2) return envAmbienteNum;

  return process.env.NFE_AMBIENTE === 'producao' ? 1 : 2;
}

function montarEnderecoEmit(enderEmit = {}) {
  return {
    ...enderEmit,
    xLgr:    sanitizarTextoXml(enderEmit.xLgr, 60),
    nro:     sanitizarTextoXml(enderEmit.nro || 'S/N', 60) || 'S/N',
    xBairro: sanitizarTextoXml(enderEmit.xBairro, 60),
    xMun:    sanitizarTextoXml(enderEmit.xMun, 60),
    UF:      sanitizarTextoXml(enderEmit.UF, 2).toUpperCase(),
  };
}

function montarNFe({ ordem, itens, cliente, emitente, numero, serie, ambiente, autXML }) {
  const tpAmb = resolverTpAmb(ambiente);
  const descontosItens = distribuirDesconto(itens, descontoDaOrdem(ordem, itens));
  const totais = calcularTotais(itens, descontosItens.reduce((acc, value) => acc + value, 0));
  const infCpl = sanitizarTextoXml(
    normalizarInformacoesComplementares(
      ordem?.informacoes_complementares ?? ordem?.informacoesComplementares
    ),
    MAX_INF_CPL,
    { lineSeparator: ' | ' }
  );

  // emit usa CNPJCPF — a lib valida e converte para a tag CNPJ ou CPF no XML
  const emit = {
    CNPJCPF:   (emitente.CNPJ || '').replace(/\D/g, ''),
    xNome:     sanitizarTextoXml(emitente.xNome, 60) || 'EMITENTE',
    xFant:     sanitizarTextoXml(emitente.xFant, 60),
    enderEmit: montarEnderecoEmit(emitente.enderEmit),
    IE:        String(emitente.IE || '').replace(/\D/g, ''),
    CRT:       emitente.CRT,
  };

  const infNFe = {
    ide: {
      cUF:      '31',
      cNF:      String(numero).slice(-8).padStart(8, '0'),
      natOp:    'VENDA DE MERCADORIA',
      mod:      '55',
      serie:    String(serie || '1'),
      nNF:      String(numero),
      dhEmi:    dhEmiBrasilia(),
      tpNF:     '1',
      idDest:   '1',
      cMunFG:   emitente.enderEmit?.cMun || COD_MUNICIPIO_IPATINGA,
      tpImp:    '1',
      tpEmis:   '1',
      cDV:      '0',    // recalculado pela lib
      tpAmb,            // number, nao string
      finNFe:   '1',
      indFinal: '1',
      indPres:  '1',
      procEmi:  '0',
      verProc:  '1.0.0.0',
    },
    emit,
    dest:   montarDest(cliente),
    ...(Array.isArray(autXML) && autXML.length > 0 ? { autXML } : {}),
    det:    itens.map((item, index) => montarItem(item, descontosItens[index])),
    total:  totais.total,
    transp: { modFrete: '9' },
    pag: {
      detPag: [{
        tPag: mapTpPag(ordem.pagamento),
        vPag: totais.vNF,
      }],
    },
  };

  if (infCpl) {
    infNFe.infAdic = { infCpl };
  }

  return { infNFe };
}

module.exports = { mapTpPag, montarNFe, normalizarInformacoesComplementares, sanitizarTextoXml };
