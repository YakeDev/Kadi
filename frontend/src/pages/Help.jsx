const topics = [
  ['Devis et factures', 'Un devis ou une facture en brouillon reste modifiable. « Émettre » attribue le numéro définitif et fige les lignes, les montants et les coordonnées.'],
  ['Corriger une facture émise', 'Elle ne se modifie pas et ne se supprime pas. Sans versement, utilisez « Annuler (avoir) » puis « Dupliquer » pour préparer la version correcte. Avec des versements, annulez-les d’abord.'],
  ['Paiements', 'Enregistrez chaque versement depuis « Versements ». Un reçu PDF est disponible pour chacun.'],
  ['Envoyer au client', '« Envoyer par email » joint le PDF à l’adresse enregistrée sur la fiche client au moment de l’émission. « WhatsApp » prépare un message : joignez-y le PDF téléchargé.'],
  ['Équipe', 'Le propriétaire invite des gestionnaires (saisie et encaissement) ou des personnes en lecture seule, depuis « Équipe et entreprises » dans le menu du compte.'],
  ['Vos données', 'La page « Mes données » exporte vos factures, versements et clients, importe des clients et des articles, et permet de supprimer votre compte.'],
  ['Factures normalisées', 'Les documents Kadi ne sont pas des factures normalisées de la DGI. Vérifiez vos obligations auprès de votre conseil fiscal avant de les utiliser à ce titre.']
]

const Help = () => (
  <div className='space-y-4'>
    <h1 className='text-2xl font-semibold'>Aide</h1>
    {topics.map(([title, body]) => (
      <section key={title} className='card p-4 space-y-1'>
        <h2 className='text-base font-semibold'>{title}</h2>
        <p className='text-sm text-[var(--text-muted)]'>{body}</p>
      </section>
    ))}
  </div>
)

export default Help
