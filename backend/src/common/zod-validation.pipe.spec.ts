import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe';

describe('ZodValidationPipe', () => {
  const schema = z.object({
    email: z.string().email(),
    age: z.number().int().min(0),
  });

  const pipe = new ZodValidationPipe(schema);

  it('retorna os dados parseados quando a entrada é válida', () => {
    const result = pipe.transform({ email: 'user@example.com', age: 14 });
    expect(result).toEqual({ email: 'user@example.com', age: 14 });
  });

  it('lança BadRequestException com lista de mensagens quando inválido', () => {
    expect(() => pipe.transform({ email: 'invalid', age: -1 })).toThrow(BadRequestException);
    try {
      pipe.transform({ email: 'invalid', age: -1 });
    } catch (err) {
      const response = (err as BadRequestException).getResponse() as {
        error: string;
        message: string[];
      };
      expect(response.error).toBe('Erro de validação');
      expect(Array.isArray(response.message)).toBe(true);
      expect(response.message.length).toBeGreaterThanOrEqual(2);
    }
  });
});
