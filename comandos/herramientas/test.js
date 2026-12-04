const IMG = 'https://upload.lntrl.dev/f/beypeyg.jpg';

const image = () => ({
  __typename: 'GenAIImagePrimitive',
  asset_query_status: 'FETCHED',
  preview_image: { url: IMG, mime_type: 'image/jpeg', width: 800, height: 450 },
  full_image: { url: IMG, mime_type: 'image/jpeg', width: 1600, height: 900 },
  source: { source_type: 'IMAGE_GEN', source_display_name: 'beypeyg.jpg' },
});

const step = (header, extra = {}) => ({ __typename: 'GenAIStepThoughtEntry', header, ...extra });

const link = (url, title, favicon_url) => ({ __typename: 'GenAIStepWebLinkSource', url, title, favicon_url });

const stepEntries = () => [
  step('title'),
  step('title', { body: 'deskripsi' }),
  step('title', {
    body: 'title + deskripsi + url',
    sources: [
      link('https://en.wikipedia.org/wiki/Coffee', 'Coffee — Wikipedia', 'https://en.wikipedia.org/static/images/icons/wikipedia.png'),
      link('https://github.com', 'GitHub', 'https://github.githubassets.com/favicons/favicon.png'),
    ],
  }),
  step('title', { artifacts: [image()] }),
  step('title', { body: 'title + deskripsi + image', artifacts: [image()] }),
  step('title', {
    body: 'title + deskripsi + image + url',
    sources: [link('https://www.healthline.com/nutrition/coffee-benefits', 'Coffee: Health Benefits, Nutrition, and Risks — Healthline', 'https://www.healthline.com/favicon.ico')],
    artifacts: [image()],
  }),
];

const screens = () => [{
  __typename: 'FOAUnifiedResponseEmbeddedScreen',
  title: 'Thoughts',
  content: [{
    __typename: 'FOAEmbeddedScreenContentTabbed',
    tabs: [{
      __typename: 'FOAUnifiedResponseTab',
      id: 'steps',
      tab_header: 'Steps',
      sections: [],
      step_entries: stepEntries(),
    }],
  }],
}];

const section = primitive => ({
  __typename: 'GenAIUnifiedResponseSection',
  view_model: { __typename: 'GenAISingleLayoutViewModel', primitive },
});

const variants = {
  1: () => [
    section({ __typename: 'GenAIMarkdownTextUXPrimitive', text: '' }),
    section({ __typename: 'GenAIBotProgressStatusPrimitive', title: 'full step', is_in_progress: true, icon: 'THINKING' }),
  ],
  2: () => [
    section({ __typename: 'GenAIMetadataTextPrimitive', text: 'full step' }),
  ],
};

export default {
  name: 'steps',
  aliases: ['pasos'],
  description: 'Prueba el mensaje de respuesta enriquecida con pasos (variante 1 o 2).',
  async execute(m, { personality, bot, args, prefix }) {
    const option = args[0] || '1';
    if (!variants[option]) {
      return m.reply(`> ${personality.emoji('🌳')} Usa *${prefix}steps 1* o *${prefix}steps 2*.`);
    }
    try {
      const data = Buffer.from(JSON.stringify({
        __typename: 'GenAIUnifiedResponse',
        response_id: `steps-${option}-${Date.now()}`,
        sections: variants[option](),
        embedded_screens: screens(),
      }));
      await bot.sock.relayMessage(m.chat, {
        botForwardedMessage: {
          message: {
            richResponseMessage: {
              messageType: 1,
              unifiedResponse: { data },
              contextInfo: {
                forwardingScore: 3,
                isForwarded: true,
                forwardedAiBotMessageInfo: { botJid: '259786046210223@bot' },
                forwardOrigin: 4,
                botMessageSharingInfo: { botEntryPointOrigin: 1, forwardScore: 4 },
              },
            },
          },
        },
      }, {});
      await m.react('✅');
    } catch (err) {
      await m.react('❌');
      await m.reply(`> ${personality.emoji('🌳')} Error: ${err.message}`);
    }
  },
};
