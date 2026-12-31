// IronCalc creates its i18next instance without init(); i18next 26 then never initializes it.
import i18next from 'i18next';

const create = i18next.createInstance.bind(i18next);
i18next.createInstance = (options = {}, callback) => {
  const inst = create(options, callback);
  if (!callback && !inst.isInitialized) inst.init();
  return inst;
};
