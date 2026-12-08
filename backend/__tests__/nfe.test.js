import { describe, it, expect, vi } from 'vitest';
import { montarNFe } from '../domain/nfeRules.js';

// Mock do wizard - nao chama SEFAZ
vi.mock('../utils/nfe', () => ({
  getNFEWizard: () => ({
    NFeAutorizacao: vi.fn().mockResolvedValue({
      protNFe: { infProt: { nProt: '131260001', chNFe: '3126053100000000001055000010000000011' } },
      xmlAssinado: '<nfeProc>mock</nfeProc>',
    }),
  }),
  resetNFEWizard: vi.fn(),
}));

const ordem    = { id: 1, valortotal: 150.00, nfe_serie: '1' };
const cliente  = { name: 'Joao Teste', cpf: '123.456.789-09' };
const emitente = {
  CNPJ: '00000000000000', xNome: 'ARTE E MOLDURAS LTDA',
  xFant: 'Arte e Molduras', IE: '0000000000', CRT: '1',
  enderEmit: { xLgr:'Rua', nro:'1', xBairro:'Centro', cMun:'3131307', xMun:'Ipatinga', UF:'MG', CEP:'35160000', cPais:'1058', xPais:'Brasil' },
};
const itens = [
  { produto_id: 1, nome: 'Moldura MDF',           quantidade: 2, preco_unitario: 50, ncm: '44140000', cfop: '5102', csosn: '400', unidade: 'UN', origem_fiscal: 0 },
  { produto_id: 2, nome: 'Quadro Personalizado',  quantidade: 1, preco_unitario: 50, ncm: '49119100', cfop: '5102', csosn: '400', unidade: 'UN', origem_fiscal: 0 },
];

describe('montarNFe', () => {
  // montarNFe retorna { infNFe: { ide, dest, det, total, ... } }
  // Os campos ficam dentro de infNFe - a lib nfewizard-io exige esse wrapper

  it('deve montar a estrutura basica da NF-e', () => {
    const { infNFe } = montarNFe({ ordem, itens, cliente, emitente, numero: 1, serie: '1' });
    expect(infNFe.ide.mod).toBe('55');
    expect(infNFe.ide.nNF).toBe('1');
    expect(infNFe.ide.cMunFG).toBe('3131307');
    expect(infNFe.emit.enderEmit.cMun).toBe('3131307');
    expect(infNFe.det).toHaveLength(2);
    expect(infNFe.dest.xNome).toBe('JOAO TESTE');
  });

  it('usa ambiente informado como tpAmb numerico', () => {
    const homologacao = montarNFe({ ordem, itens, cliente, emitente, numero: 1, serie: '1', ambiente: 2 });
    const producao = montarNFe({ ordem, itens, cliente, emitente, numero: 1, serie: '1', ambiente: 1 });

    expect(homologacao.infNFe.ide.tpAmb).toBe(2);
    expect(producao.infNFe.ide.tpAmb).toBe(1);
  });

  it('inclui autorizados XML quando informados', () => {
    const autXML = [
      { CPF: '12345678901' },
      { CNPJ: '07500718000196' },
    ];

    const { infNFe } = montarNFe({ ordem, itens, cliente, emitente, numero: 1, serie: '1', autXML });

    expect(infNFe.autXML).toEqual(autXML);
  });

  it('inclui informacoes complementares em infAdic.infCpl sanitizadas para o XSD da NF-e', () => {
    const { infNFe } = montarNFe({
      ordem: {
        ...ordem,
        informacoes_complementares: 'Entrega combinada com cliente.\nPedido interno 123.\nChave PIX — CNPJ: 07.600.718/0001-95',
      },
      itens,
      cliente,
      emitente,
      numero: 8,
      serie: '1',
    });

    expect(infNFe.infAdic).toEqual({
      infCpl: 'Entrega combinada com cliente. | Pedido interno 123. | Chave PIX - CNPJ: 07.600.718/0001-95',
    });
  });

  it('posiciona autXML antes de det e valida payload completo contra o XSD oficial enviNFe_v4.00', async () => {
    const xml2js = require('xml2js');
    const shared = require('@nfewizard/shared');

    const { infNFe } = montarNFe({
      ordem: {
        ...ordem,
        pagamento: 'Pix',
        valortotal: 180,
        informacoes_complementares: 'Chave PIX (CNPJ): 07.600.718/0001-95\nBanco Sicoob: 756\nAgencia/Cooperativa: 3047\nConta: 1.600.167-2\nTipo: Conta corrente',
      },
      itens: [{
        id: 1,
        produto_id: 10,
        nome: 'Troféu em Acrílico personalizado 15cm',
        quantidade: 3,
        preco_unitario: 60,
        ncm: '39269090',
        cfop: '5101',
        csosn: '102',
        origem_fiscal: '0',
        unidade: 'UN',
      }],
      cliente: {
        clientenome: 'EUROVILLE GWM VEICULOS E PECAS LTDA',
        cpf: '48337247000639',
        ie: '0044667260642',
        cep: '35160291',
        logradouro: 'PEDRO LINHARES GOMES',
        c_numero: '4300',
        bairro: 'INDUSTRIAL',
        cidade: 'IPATINGA',
        uf: 'MG',
      },
      emitente,
      numero: 107,
      serie: '1',
      ambiente: 1,
      autXML: [{ CNPJ: '12345678000195' }],
    });

    const keys = Object.keys(infNFe);
    expect(keys.indexOf('autXML')).toBeGreaterThan(keys.indexOf('dest'));
    expect(keys.indexOf('autXML')).toBeLessThan(keys.indexOf('det'));

    infNFe.emit = { CNPJ: infNFe.emit.CNPJCPF, ...infNFe.emit };
    delete infNFe.emit.CNPJCPF;
    infNFe.dest = { CNPJ: infNFe.dest.CNPJCPF, ...infNFe.dest };
    delete infNFe.dest.CNPJCPF;
    infNFe.det = infNFe.det.map((det, idx) => ({ $: { nItem: idx + 1 }, ...det }));

    const builder = new xml2js.Builder({ rootName: 'NFe', headless: true, renderOpts: { pretty: false } });
    const nfeXml = builder.buildObject({
      $: { xmlns: 'http://www.portalfiscal.inf.br/nfe' },
      infNFe: { $: { versao: '4.00', Id: 'NFe31261200000000000000550010000001071000001070' }, ...infNFe },
      Signature: {
        $: { xmlns: 'http://www.w3.org/2000/09/xmldsig#' },
        SignedInfo: {
          CanonicalizationMethod: { $: { Algorithm: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315' } },
          SignatureMethod: { $: { Algorithm: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1' } },
          Reference: {
            $: { URI: '#NFe31261200000000000000550010000001071000001070' },
            Transforms: {
              Transform: [
                { $: { Algorithm: 'http://www.w3.org/2000/09/xmldsig#enveloped-signature' } },
                { $: { Algorithm: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315' } },
              ],
            },
            DigestMethod: { $: { Algorithm: 'http://www.w3.org/2000/09/xmldsig#sha1' } },
            DigestValue: 'AAAAAAAAAAAAAAAAAAAAAAAAAAA=',
          },
        },
        SignatureValue: 'AAAA',
        KeyInfo: { X509Data: { X509Certificate: 'AAAA' } },
      },
    });
    const enviXml = `<enviNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe"><idLote>1</idLote><indSinc>1</indSinc>${nfeXml}</enviNFe>`;

    const env = new shared.Environment({
      dfe: { pathCertificado: '', senhaCertificado: '', UF: 'MG' },
      nfe: { ambiente: 1, versaoDF: '4.00' },
      lib: { useForSchemaValidation: 'validateSchemaJsBased' },
    });
    const util = new shared.Utility(env);
    const result = await util.validateSchemaJsBased(enviXml, 'NFEAutorizacao');
    expect(result).toMatchObject({ success: true });
  });

  it('dest sem CPF quando cliente nao tem CPF valido', () => {
    const { infNFe } = montarNFe({ ordem, itens, cliente: { name: 'Consumidor' }, emitente, numero: 2, serie: '1' });
    // Consumidor final sem CPF usa CNPJCPF='11111111111' (CPF generico)
    expect(infNFe.dest.CNPJCPF).toBe('11111111111');
    expect(infNFe.dest.xNome).toBe('CONSUMIDOR');
  });

  it('dest aceita CNPJ de pessoa juridica com IE — indIEDest=1', () => {
    const { infNFe } = montarNFe({
      ordem,
      itens,
      cliente: { name: 'TREM DAS CORES MATERIAIS PARA PINTURA LTDA', cpf: '07.500.718/0001-96', ie: '123456789' },
      emitente,
      numero: 5,
      serie: '1',
    });
    expect(infNFe.dest.CNPJCPF).toBe('07500718000196');
    expect(infNFe.dest.IE).toBe('123456789');
    expect(infNFe.dest.indIEDest).toBe('1');
    expect(Object.keys(infNFe.dest).indexOf('indIEDest')).toBeLessThan(Object.keys(infNFe.dest).indexOf('IE'));
  });

  it('dest CNPJ sem IE — indIEDest=2 (contribuinte isento)', () => {
    const { infNFe } = montarNFe({
      ordem,
      itens,
      cliente: { name: 'EMPRESA SEM IE LTDA', cpf: '07.500.718/0001-96', ie: '' },
      emitente,
      numero: 5,
      serie: '1',
    });
    expect(infNFe.dest.CNPJCPF).toBe('07500718000196');
    expect(infNFe.dest.indIEDest).toBe('2');
    expect(infNFe.dest.IE).toBeUndefined();
  });

  it('dest CNPJ com IE=ISENTO — indIEDest=2', () => {
    const { infNFe } = montarNFe({
      ordem,
      itens,
      cliente: { name: 'EMPRESA ISENTA LTDA', cpf: '07.500.718/0001-96', ie: 'ISENTO' },
      emitente,
      numero: 5,
      serie: '1',
    });
    expect(infNFe.dest.indIEDest).toBe('2');
    expect(infNFe.dest.IE).toBeUndefined();
  });

  it('dest CPF sem IE — indIEDest=9 (nao contribuinte)', () => {
    const { infNFe } = montarNFe({
      ordem,
      itens,
      cliente: { name: 'JOAO PESSOA', cpf: '123.456.789-09', ie: '' },
      emitente,
      numero: 5,
      serie: '1',
    });
    expect(infNFe.dest.indIEDest).toBe('9');
    expect(infNFe.dest.IE).toBeUndefined();
  });

  it('dest CNPJ com ind_ie_dest explicito=9 — respeita override (associacao nao contribuinte)', () => {
    const { infNFe } = montarNFe({
      ordem,
      itens,
      cliente: { name: 'ASSOCIACAO CULTURAL XYZ', cpf: '07.500.718/0001-96', ie: '', ind_ie_dest: '9' },
      emitente,
      numero: 5,
      serie: '1',
    });
    expect(infNFe.dest.indIEDest).toBe('9');
    expect(infNFe.dest.IE).toBeUndefined();
  });

  it('calcula vNF corretamente', () => {
    const { infNFe } = montarNFe({ ordem, itens, cliente, emitente, numero: 3, serie: '1' });
    expect(Number(infNFe.total.ICMSTot.vNF)).toBeCloseTo(150.00, 2);
  });

  it('informa desconto da OS nos totais fiscais e distribui nos itens', () => {
    const { infNFe } = montarNFe({
      ordem: { ...ordem, valortotal: 135, descontovalor: 15 },
      itens,
      cliente,
      emitente,
      numero: 6,
      serie: '1',
    });

    expect(infNFe.det[0].prod.vDesc).toBe('10.00');
    expect(infNFe.det[1].prod.vDesc).toBe('5.00');
    expect(Object.keys(infNFe.det[0].prod).indexOf('vDesc')).toBeLessThan(Object.keys(infNFe.det[0].prod).indexOf('indTot'));
    expect(infNFe.total.ICMSTot.vProd).toBe('150.00');
    expect(infNFe.total.ICMSTot.vDesc).toBe('15.00');
    expect(infNFe.total.ICMSTot.vNF).toBe('135.00');
    expect(infNFe.pag.detPag[0].vPag).toBe('135.00');
  });

  it('infere desconto quando OS legada tem total menor que os itens', () => {
    const { infNFe } = montarNFe({
      ordem: { ...ordem, valortotal: 140 },
      itens,
      cliente,
      emitente,
      numero: 7,
      serie: '1',
    });

    expect(infNFe.total.ICMSTot.vDesc).toBe('10.00');
    expect(infNFe.total.ICMSTot.vNF).toBe('140.00');
    expect(infNFe.pag.detPag[0].vPag).toBe('140.00');
  });

  it('aplica ICMSSN102 para CSOSN 400 e PISNT/COFINSNT CST 07 para Simples Nacional', () => {
    // ICMSSN400 nao existe no XSD da SEFAZ - CSOSN 400 mapeia para ICMSSN102
    // PIS/COFINS no Simples Nacional usa PISNT/COFINSNT com CST 07 (nao tributado)
    const { infNFe } = montarNFe({ ordem, itens, cliente, emitente, numero: 4, serie: '1' });
    const imp = infNFe.det[0].imposto;
    expect(imp.ICMS.ICMSSN102.CSOSN).toBe('400');
    expect(imp.PIS.PISNT.CST).toBe('07');
    expect(imp.COFINS.COFINSNT.CST).toBe('07');
  });

  it('monta NF-e from an avulsa-shaped fiscal DTO without an OS id', () => {
    const { infNFe } = montarNFe({
      ordem: { valortotal: 91, descontovalor: 0, pagamento: 'Pix' },
      itens: [{
        produto_id: null,
        nome: 'Item avulso',
        quantidade: 2,
        preco_unitario: 45.5,
        ncm: '44151000',
        cfop: '5102',
        csosn: '400',
        unidade: 'UN',
        origem_fiscal: '0',
      }],
      cliente: {
        clientenome: 'Cliente Fiscal',
        cpf: '12345678901',
        logradouro: 'Rua A',
        c_numero: '10',
        bairro: 'Centro',
        cidade: 'Ipatinga',
        uf: 'MG',
        cep: '35160000',
      },
      emitente,
      numero: 300,
      serie: '1',
      ambiente: 2,
    });

    expect(infNFe.det).toHaveLength(1);
    expect(infNFe.total.ICMSTot.vNF).toBe('91.00');
    expect(infNFe.pag.detPag[0].tPag).toBe('17');
  });
});
