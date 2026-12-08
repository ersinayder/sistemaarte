import React from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '../services/api'
import NotasFiscais from './NotasFiscais'

const adminPermissions = [
  'nfe.emitir',
  'nfe.cancelar',
  'nfe.cce',
  'nfe.xml',
  'nfe.danfe',
  'nfe.lixeira',
  'nfe.inutilizar',
  'nfe.integridade',
  'nfe.exportar',
  'nfe.conciliar',
]

let authState = {
  can: (permission) => adminPermissions.includes(permission),
}

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => authState,
}))

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
}))

vi.mock('../components/nfe/InutilizacaoModal', () => ({
  default: ({ open }) => open ? <div role="dialog">Modal inutilizacao</div> : null,
}))

describe('NotasFiscais inutilizacao manual', () => {
  beforeEach(() => {
    authState = {
      can: (permission) => adminPermissions.includes(permission),
    }
    api.get.mockReset()
    api.post.mockReset()
    api.delete.mockReset()
    global.URL.createObjectURL = vi.fn(() => 'blob:test')
    global.URL.revokeObjectURL = vi.fn()
    HTMLAnchorElement.prototype.click = vi.fn()
    api.get.mockResolvedValue({
      data: {
        notas: [],
        meta: { ambiente: 1, autorizadas_homologacao: 0, alvo_homologacao: 10 },
      },
    })
  })

  it('mostra acao de inutilizacao somente para admin', async () => {
    render(<NotasFiscais />)

    expect(await screen.findByRole('button', { name: /inutilizar/i })).toBeInTheDocument()
  })

  it('nao mostra acao de inutilizacao para caixa', async () => {
    authState = { can: () => false }

    render(<NotasFiscais />)

    await screen.findByRole('heading', { name: /notas fiscais/i })
    expect(screen.queryByRole('button', { name: /inutilizar/i })).not.toBeInTheDocument()
  })

  it('abre modal de exportacao e baixa ZIP com parametros selecionados', async () => {
    const user = userEvent.setup()
    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({ data: { notas: [], meta: { ambiente: 1 } } })
      }
      if (url === '/nfe/exportar') {
        return Promise.resolve({ data: new Blob(['zip']) })
      }
      return Promise.resolve({ data: [] })
    })

    render(<NotasFiscais />)

    await user.click(await screen.findByRole('button', { name: /exportar/i }))
    const dialog = screen.getByRole('dialog', { name: /exportar nf-e/i })
    expect(within(dialog).getByRole('heading', { name: /exportar nf-e/i })).toBeInTheDocument()

    fireEvent.change(within(dialog).getByLabelText(/tipo/i), { target: { value: 'danfe' } })
    fireEvent.change(within(dialog).getByLabelText(/data inicial/i), { target: { value: '2026-06-01' } })
    fireEvent.change(within(dialog).getByLabelText(/data final/i), { target: { value: '2026-06-30' } })

    await user.click(within(dialog).getByRole('button', { name: /^exportar$/i }))

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/nfe/exportar', expect.objectContaining({
        params: { tipo: 'danfe', inicio: '2026-06-01', fim: '2026-06-30' },
        responseType: 'blob',
        timeout: 120000,
        skipGlobalErrorToast: true,
      }))
    })
  })

  it('baixa DANFE individual como PDF sem abrir nova aba', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const user = userEvent.setup()
    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({
          data: {
            notas: [{
              id: 1,
              numero: 'OS-1',
              clientenome: 'Cliente',
              servico: 'Quadro',
              valortotal: 100,
              status: 'Entregue',
              nfe_status: 'autorizado',
              nfe_numero: '000000285',
              nfe_serie: '1',
              nfe_chave: '31260507500718000196550010000002851000000285',
              nfe_emitida_em: '2026-06-10T10:00:00-03:00',
            }],
            meta: { ambiente: 1 },
          },
        })
      }
      if (url.includes('/danfe')) {
        return Promise.resolve({ data: new Blob(['pdf']) })
      }
      return Promise.resolve({ data: [] })
    })

    render(<NotasFiscais />)

    await user.click(await screen.findByRole('button', { name: /danfe/i }))

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(
        '/nfe/31260507500718000196550010000002851000000285/danfe',
        expect.objectContaining({ responseType: 'blob', timeout: 45000 })
      )
    })
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
  }, 15000)

  it('abre DANFE em nova aba com formato html quando motor de PDF falha no servidor', async () => {
    const user = userEvent.setup()
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({
          data: {
            notas: [{
              origem: 'ordem',
              ordemid: 285,
              nfe_numero: '000000285',
              nfe_serie: 1,
              nfe_status: 'autorizado',
              nfe_chave: '31260507500718000196550010000002851000000285',
              nfe_emitida_em: '2026-06-10T10:00:00-03:00',
            }],
            meta: { ambiente: 1 },
          },
        })
      }
      if (url.includes('/danfe')) {
        const errorBlob = new Blob(
          [JSON.stringify({ erro: 'Chrome/Edge nao encontrado para gerar DANFE PDF. Configure DANFE_PDF_CHROME_PATH ou PUPPETEER_EXECUTABLE_PATH.' })],
          { type: 'application/json' }
        )
        const error = new Error('Request failed with status code 500')
        error.response = { status: 500, data: errorBlob }
        return Promise.reject(error)
      }
      return Promise.resolve({ data: [] })
    })

    render(<NotasFiscais />)

    await user.click(await screen.findByRole('button', { name: /danfe/i }))

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        '/api/nfe/31260507500718000196550010000002851000000285/danfe?formato=html',
        '_blank',
        'noopener,noreferrer'
      )
    })
    openSpy.mockRestore()
  }, 15000)

  it('abre o modo avulso a partir do modal de emissao', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({ data: { notas: [], meta: { ambiente: 1 } } })
      }
      if (url === '/ordens') {
        return Promise.resolve({ data: [] })
      }
      if (url === '/produtos') {
        return Promise.resolve({ data: [{ id: 1, nome: 'Moldura cadastrada', preco: 80, ncm: '44151000', cfop: '5102', csosn: '400', origem_fiscal: 0, unidade: 'UN' }] })
      }
      if (url === '/clientes') {
        return Promise.resolve({ data: { clientes: [{ id: 5, name: 'Cliente Cadastrado' }] } })
      }
      if (url === '/nfe/avulsa/preview') {
        return Promise.resolve({
          data: {
            origem: 'avulsa',
            ordem: { numero: 'Avulsa', servico: 'NF-e avulsa', pagamento: 'Pix', valortotal: 0 },
            cliente: { nome: '', documento: '', ie: '', logradouro: '', numero: '', bairro: '', cidade: '', uf: '', cep: '' },
            emitente: { xNome: 'Arte' },
            fiscal: { ambiente: 1, serie: '1' },
            itens: [],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })

    render(<NotasFiscais />)

    await userEvent.click(await screen.findByRole('button', { name: /emitir nf-e/i }))
    await userEvent.click(await screen.findByRole('button', { name: /avulsa/i }))

    expect(await screen.findByText('NF-e avulsa')).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/buscar produto cadastrado/i)).toBeInTheDocument()
  })

  it('renderiza a origem avulsa na lista de NF-e', async () => {
    api.get.mockResolvedValue({
      data: {
        notas: [{
          id: 1,
          origem: 'avulsa',
          numero: 'Avulsa',
          clientenome: 'Cliente Avulso',
          servico: 'NF-e avulsa',
          valortotal: 80,
          nfe_status: 'autorizado',
          nfe_numero: '301',
          nfe_serie: '1',
        }],
        meta: { ambiente: 1 },
      },
    })

    render(<NotasFiscais />)

    expect(await screen.findByText('Avulsa')).toBeInTheDocument()
    expect(screen.getByText('Cliente Avulso')).toBeInTheDocument()
  })

  it('envia informacoes complementares da revisao na NF-e avulsa', async () => {
    const previaVazia = {
      origem: 'avulsa',
      ordem: { numero: 'Avulsa', servico: 'NF-e avulsa', pagamento: 'Pix', valortotal: 0 },
      cliente: { nome: '', documento: '', ie: '', logradouro: '', numero: '', bairro: '', cidade: '', uf: '', cep: '' },
      emitente: { xNome: 'Arte' },
      fiscal: { ambiente: 1, serie: '1' },
      itens: [],
      informacoes_complementares: '',
    }

    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({ data: { notas: [], meta: { ambiente: 1 } } })
      }
      if (url === '/ordens') {
        return Promise.resolve({ data: [] })
      }
      if (url === '/produtos') {
        return Promise.resolve({ data: [{ id: 1, nome: 'Moldura cadastrada', preco: 80, ncm: '44151000', cfop: '5102', csosn: '400', origem_fiscal: 0, unidade: 'UN' }] })
      }
      if (url === '/clientes') {
        return Promise.resolve({ data: { clientes: [] } })
      }
      if (url === '/nfe/avulsa/preview') {
        return Promise.resolve({ data: previaVazia })
      }
      return Promise.resolve({ data: {} })
    })
    api.post.mockImplementation((url, body) => {
      if (url === '/nfe/avulsa/preview') {
        return Promise.resolve({
          data: {
            ...previaVazia,
            ordem: { ...previaVazia.ordem, valortotal: 80 },
            itens: body.itens,
            informacoes_complementares: body.informacoes_complementares || '',
          },
        })
      }
      if (url === '/nfe/avulsa') {
        return Promise.resolve({ data: { ok: true } })
      }
      return Promise.resolve({ data: {} })
    })

    render(<NotasFiscais />)

    await userEvent.click(await screen.findByRole('button', { name: /emitir nf-e/i }))
    await userEvent.click(await screen.findByRole('button', { name: /avulsa/i }))
    await userEvent.click(await screen.findByRole('button', { name: /moldura cadastrada/i }))
    const revisar = await screen.findByRole('button', { name: /revisar dados/i })
    await waitFor(() => expect(revisar).not.toBeDisabled())
    await userEvent.click(revisar)

    const campo = await screen.findByRole('textbox', { name: /informacoes complementares/i })
    await userEvent.type(campo, 'Entrega combinada com cliente.')
    const botoesEmitir = screen.getAllByRole('button', { name: /emitir nf-e/i })
    await userEvent.click(botoesEmitir[botoesEmitir.length - 1])

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/nfe/avulsa',
        expect.objectContaining({
          informacoes_complementares: 'Entrega combinada com cliente.',
        }),
        expect.any(Object)
      )
    })
  }, 15000)

  it('posiciona informacoes complementares depois dos itens com campo compacto', async () => {
    const previaComItem = {
      origem: 'avulsa',
      ordem: { numero: 'Avulsa', servico: 'NF-e avulsa', pagamento: 'Pix', valortotal: 80 },
      cliente: { nome: '', documento: '', ie: '', logradouro: '', numero: '', bairro: '', cidade: '', uf: '', cep: '' },
      emitente: { xNome: 'Arte' },
      fiscal: { ambiente: 1, serie: '1' },
      itens: [{
        id: 'produto-1',
        nome: 'Moldura cadastrada',
        quantidade: 1,
        preco_unitario: 80,
        subtotal: 80,
        ncm: '44151000',
        cfop: '5102',
        csosn: '400',
        origem_fiscal: '0',
        unidade: 'UN',
      }],
      informacoes_complementares: '',
    }

    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({ data: { notas: [], meta: { ambiente: 1 } } })
      }
      if (url === '/ordens') {
        return Promise.resolve({ data: [] })
      }
      if (url === '/produtos') {
        return Promise.resolve({ data: [{ id: 1, nome: 'Moldura cadastrada', preco: 80, ncm: '44151000', cfop: '5102', csosn: '400', origem_fiscal: 0, unidade: 'UN' }] })
      }
      if (url === '/clientes') {
        return Promise.resolve({ data: { clientes: [] } })
      }
      if (url === '/nfe/avulsa/preview') {
        return Promise.resolve({ data: { ...previaComItem, itens: [] } })
      }
      return Promise.resolve({ data: {} })
    })
    api.post.mockResolvedValue({ data: previaComItem })

    render(<NotasFiscais />)

    await userEvent.click(await screen.findByRole('button', { name: /emitir nf-e/i }))
    await userEvent.click(await screen.findByRole('button', { name: /avulsa/i }))
    await userEvent.click(await screen.findByRole('button', { name: /moldura cadastrada/i }))
    const revisar = await screen.findByRole('button', { name: /revisar dados/i })
    await waitFor(() => expect(revisar).not.toBeDisabled())
    await userEvent.click(revisar)

    const itensTitulo = await screen.findByText('Itens da NF-e')
    const campo = screen.getByRole('textbox', { name: /informacoes complementares/i })

    expect(Boolean(itensTitulo.compareDocumentPosition(campo) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
    expect(campo).toHaveAttribute('rows', '2')
    expect(campo).toHaveStyle({ minHeight: '52px' })
  })

  it('reemitir nota rejeitada carrega a OS correta pelo ordemid e nao pelo id da nota fiscal', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({
          data: {
            notas: [{
              id: 90,
              ordemid: 654,
              origem: 'ordem',
              numero: 'OS-0654',
              numero_os: 'OS-0654',
              clientenome: 'Paroquia Sao Sebastiao',
              servico: 'Corte a Laser',
              valortotal: 1990,
              status: 'Pronto',
              nfe_status: 'rejeitado',
              nfe_numero: '000000347',
              nfe_serie: '1',
              nfe_rejeicao_motivo: 'Rejeicao SEFAZ',
            }],
            meta: { ambiente: 1 },
          },
        })
      }
      if (url === '/nfe/emitir/654/preview') {
        return Promise.resolve({
          data: {
            ordem: { id: 654, numero: 'OS-0654', status: 'Pronto', valortotal: 1990, pagamento: 'Pix' },
            cliente: {
              nome: 'Paroquia Sao Sebastiao',
              documento: '12345678000199',
              cep: '35162372',
              logradouro: 'Rua Principal',
              numero: '100',
              bairro: 'Centro',
              cidade: 'Ipatinga',
              uf: 'MG',
            },
            emitente: { xNome: 'Arte' },
            fiscal: { ambiente: 1, serie: '1' },
            itens: [{
              id: 1,
              produto_id: 10,
              nome: 'Corte a laser',
              quantidade: 1,
              preco_unitario: 1990,
              subtotal: 1990,
              ncm: '44151000',
              cfop: '5101',
              csosn: '102',
              origem_fiscal: 0,
              unidade: 'UN',
            }],
          },
        })
      }
      return Promise.resolve({ data: {} })
    })

    render(<NotasFiscais />)

    const botaoReemitir = await screen.findByRole('button', { name: /reemitir/i })
    await userEvent.click(botaoReemitir)

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/nfe/emitir/654/preview', expect.anything())
    })
    expect(api.get).not.toHaveBeenCalledWith('/nfe/emitir/90/preview', expect.anything())

    expect(await screen.findAllByText('OS-0654')).toHaveLength(2)
    expect(await screen.findByDisplayValue('Paroquia Sao Sebastiao')).toBeInTheDocument()
  })

  it('permite conciliar localmente apontamento de nfe_cancelada_os_entregue no modal de auditoria', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/nfe') {
        return Promise.resolve({ data: { notas: [], meta: { ambiente: 1 } } })
      }
      if (url === '/nfe/integridade-financeira') {
        return Promise.resolve({
          data: {
            itens: [{
              ordemId: 780,
              numero: 'OS-0780',
              clienteNome: 'Alex G',
              statusOS: 'Entregue',
              nfeStatus: 'cancelado',
              valorOS: 264,
              tipo: 'nfe_cancelada_os_entregue',
              severidade: 'aviso',
              mensagem: 'NF-e cancelada vinculada a OS entregue. Revise se houve reemissao ou ajuste operacional.',
            }],
            meta: { total: 1, criticos: 0, avisos: 1 },
          },
        })
      }
      if (url === '/nfe/integridade-financeira/780') {
        return Promise.resolve({
          data: {
            ordem: { id: 780, numero: 'OS-0780', clienteNome: 'Alex G', status: 'Entregue', valorTotal: 264 },
            fiscal: { status: 'cancelado', chave: '31261007600718000195550010000003681000003680', xmlLocal: 'presente', valorNFe: 154 },
            apontamentos: [{
              tipo: 'nfe_cancelada_os_entregue',
              severidade: 'aviso',
              valorOS: 264,
              valorNFe: 154,
              mensagem: 'NF-e cancelada vinculada a OS entregue. Revise se houve reemissao ou ajuste operacional.',
            }],
            orientacao: 'Conferencia manual necessaria. Esta auditoria nao altera OS, caixa ou NF-e.',
          },
        })
      }
      return Promise.resolve({ data: {} })
    })
    api.post.mockResolvedValue({ data: { ok: true } })

    render(<NotasFiscais />)

    await userEvent.click(await screen.findByRole('button', { name: /auditar/i }))
    const botaoConciliar = await screen.findByRole('button', { name: /conciliar localmente/i })
    await userEvent.click(botaoConciliar)

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/nfe/integridade-financeira/780/conciliar',
        { motivo: 'NF-e cancelada conferida manualmente; OS entregue regularizada.' },
        { skipGlobalErrorToast: true }
      )
    })
  })
})
