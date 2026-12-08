import { describe, expect, it } from 'vitest';
import nfeUtils from '../utils/nfe.js';

describe('nfe communication errors', () => {
  it('identifica ECONNRESET da SEFAZ como falha temporaria de comunicacao', () => {
    const err = new Error('NFE_Autorizacao: read ECONNRESET');

    expect(nfeUtils.isSefazCommunicationError(err)).toBe(true);
    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      cstat: 'comunicacao',
      tipo: 'comunicacao',
    });
  });

  it('nao trata erro fiscal de schema como falha de comunicacao', () => {
    const err = new Error('Rejeicao: CFOP invalido');

    expect(nfeUtils.isSefazCommunicationError(err)).toBe(false);
  });

  it('identifica HTTP 404 na autorizacao como erro de endpoint SOAP', () => {
    const err = new Error('NFE_Autorizacao: Request failed with status code 404');

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      cstat: 'http_404',
      tipo: 'endpoint',
    });
  });

  it('trata rejeicao fiscal da autorizacao como erro corrigivel sem parecer timeout', () => {
    const err = new Error('NFE_Autorizacao: Rejeicao: IE do destinatario nao informada');

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      tipo: 'rejeicao',
      cstat: 'rejeicao',
      campo: 'IE do cliente',
    });
    expect(nfeUtils.getSefazErrorInfo(err).mensagem).toContain('Inscricao Estadual');
  });

  it('adiciona SOAPAction e action no content-type para autorizacao MG', () => {
    const headers = nfeUtils.normalizeSefazRequestHeaders(
      { 'Content-Type': 'application/soap+xml' },
      'https://hnfe.fazenda.mg.gov.br/nfe2/services/NFeAutorizacao4'
    );

    expect(headers.SOAPAction).toBe('http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote');
    expect(headers['Content-Type']).toContain('action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote"');
  });

  it('traduz NCM inexistente com item apontado pela SEFAZ', () => {
    const info = nfeUtils.formatarRejeicaoSefaz({
      cStat: '778',
      xMotivo: 'Rejeicao: Informado NCM inexistente [nItem:1]',
    });

    expect(info.cstat).toBe('778');
    expect(info.campo).toBe('NCM');
    expect(info.item).toBe('1');
    expect(info.mensagem).toContain('NCM do item 1 invalido ou inexistente');
    expect(info.mensagem).toContain('corrija o NCM no item da emissao');
    expect(info.motivoOriginal).toContain('Informado NCM inexistente');
  });

  it('traduz rejeicoes fiscais frequentes por codigo e palavra-chave', () => {
    expect(nfeUtils.formatarRejeicaoSefaz({
      cStat: '386',
      xMotivo: 'Rejeicao: CFOP nao permitido para o CSOSN informado [nItem:2]',
    })).toMatchObject({
      campo: 'CFOP/CSOSN',
      item: '2',
    });

    expect(nfeUtils.formatarRejeicaoSefaz({
      cStat: '999',
      xMotivo: 'Rejeicao: CPF do destinatario invalido',
    })).toMatchObject({
      campo: 'CPF/CNPJ do cliente',
      origem: 'palavra-chave',
    });
  });

  it('traduz erro tecnico de schema XML para CEP fiscal', () => {
    const err = new Error("Erro na Validacao do XML: cvc-pattern-valid. Value '' is not facet-valid with respect to pattern '[0-9]{8}' for type '#AnonType_CEPTEndereco'.");

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      tipo: 'validacao_xml',
      cstat: 'xml_cep',
      mensagem: 'CEP do cliente ou do emitente esta vazio/invalido. Informe um CEP com 8 digitos antes de emitir a NF-e.',
    });
  });

  it('traduz erro tecnico de schema XML para documento do cliente', () => {
    const err = new Error("Erro na Validacao do XML: cvc-pattern-valid. Value '' is not facet-valid with respect to pattern '[0-9]{11}|[0-9]{14}' for type '#AnonType_CNPJCPFTDest'.");

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      tipo: 'validacao_xml',
      cstat: 'xml_documento_cliente',
      mensagem: 'CPF/CNPJ do cliente esta vazio/invalido. Informe CPF com 11 digitos ou CNPJ com 14 digitos antes de emitir a NF-e.',
    });
  });

  it('traduz erro tecnico de schema XML para endereco fiscal incompleto', () => {
    const err = new Error("Erro na Validacao do XML: cvc-minLength-valid. Value '' with length = '0' is not facet-valid with respect to minLength '2' for type '#AnonType_xLgrTEndereco'.");

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      tipo: 'validacao_xml',
      cstat: 'xml_endereco',
      mensagem: 'Endereco fiscal do cliente ou do emitente esta incompleto. Preencha logradouro, numero, bairro, cidade, UF e CEP antes de emitir a NF-e.',
    });
  });

  it('nao confunde erro XSD de infCpl contendo texto CNPJ/CPF com erro de documento do cliente', () => {
    const err = new Error("Erro Não Identificado na Validação do XML: Element '{http://www.portalfiscal.inf.br/nfe}infCpl': [facet 'pattern'] The value 'Chave PIX CNPJ: 07.600.718/0001-95\nBanco Sicoob: 756' is not accepted by the pattern '[!-ÿ]{1}[ -ÿ]{0,}[!-ÿ]{1}|[!-ÿ]{1}'.");

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      tipo: 'validacao_xml',
      cstat: 'xml_inf_cpl',
    });
  });

  it('nao confunde erro XSD de produto cujo nome contem CPF, NCM ou UF com outros campos', () => {
    const err = new Error("Erro Não Identificado na Validação do XML: Element '{http://www.portalfiscal.inf.br/nfe}xProd': [facet 'pattern'] The value 'PLACA CPF/CNPJ NCM UF ' is not accepted by the pattern '[!-ÿ]{1}[ -ÿ]{0,}[!-ÿ]{1}|[!-ÿ]{1}'.");

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      tipo: 'validacao_xml',
      cstat: 'xml_schema',
    });
  });

  it('classifica erro de validaDocumento da nfewizard-io como validacao_xml', () => {
    const err = new Error('CNPJ do destinatário é inválido');

    expect(nfeUtils.getSefazErrorInfo(err)).toMatchObject({
      tipo: 'validacao_xml',
      cstat: 'xml_documento_cliente',
    });
  });

  it('decide quando uma falha de autorizacao permite devolver a numeracao local', () => {
    expect(nfeUtils.deveDevolverNumeroNFeAposFalhaAutorizacao({
      tipo: 'validacao_xml',
      cstat: 'xml_schema',
    })).toBe(true);

    expect(nfeUtils.deveDevolverNumeroNFeAposFalhaAutorizacao({
      tipo: 'rejeicao',
      cstat: '386',
    })).toBe(true);

    expect(nfeUtils.deveDevolverNumeroNFeAposFalhaAutorizacao({
      tipo: 'comunicacao',
      cstat: 'comunicacao',
    })).toBe(false);

    expect(nfeUtils.deveDevolverNumeroNFeAposFalhaAutorizacao({
      tipo: 'endpoint',
      cstat: 'http_404',
    })).toBe(false);

    for (const cstat of ['204', '205', '206', '302', '303']) {
      expect(nfeUtils.deveDevolverNumeroNFeAposFalhaAutorizacao({
        tipo: 'rejeicao',
        cstat,
      })).toBe(false);
    }
  });
});
