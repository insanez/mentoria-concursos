// Foto de perfil do aluno. Passa pelo mesmo /api/rpc do Worker.
import { rpcCall } from './api';

export const photosApi = {
  /** JPEG em base64, sem o prefixo data:. */
  save: (base64: string) => rpcCall<string>('setProfilePhoto', base64),
  /** Sem id, tira a própria; com id, só o mentor. */
  remove: (studentId?: string) => (studentId ? rpcCall<void>('removeProfilePhoto', studentId) : rpcCall<void>('removeProfilePhoto')),
};
