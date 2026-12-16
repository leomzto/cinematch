import { ArgumentsHost, BadRequestException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

function createMockHost(url = '/api/v1/test') {
  const status = jest.fn();
  const json = jest.fn();
  status.mockReturnValue({ json });

  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url, method: 'GET', id: 'req-123' }),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  it('formata HttpException preservando status e mensagem', () => {
    const filter = new AllExceptionsFilter(true);
    const { host, status, json } = createMockHost('/api/v1/health');

    filter.catch(new BadRequestException('Parâmetro inválido'), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: 'Parâmetro inválido',
        path: '/api/v1/health',
        requestId: 'req-123',
      }),
    );
  });

  it('oculta detalhes internos de erro 500 em produção', () => {
    const filter = new AllExceptionsFilter(true);
    const { host, status, json } = createMockHost();
    jest.spyOn((filter as unknown as { logger: { error: jest.Mock } }).logger, 'error').mockImplementation();

    filter.catch(new Error('segredo-interno-db'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        message: 'Erro interno inesperado.',
      }),
    );
  });
});
