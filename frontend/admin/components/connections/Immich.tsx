import { api } from '../../api';
import { t } from '../../../src/core/i18n.js';
import { KeyedConnection } from './shared';

export function Immich() {
  return (
    <KeyedConnection
      id="connection-immich"
      title="Immich"
      hint={t('admin.immich.hint')}
      keyHint={t('admin.immich.keyHint')}
      placeholder="http://immich.local:2283"
      consequence={t('admin.immich.consequence')}
      load={api.getImmich}
      save={api.saveImmich}
      forgetIt={api.forgetImmich}
      connectedText={(result) => t('admin.immich.connected', { count: Number(result.albums ?? 0) })}
    />
  );
}
