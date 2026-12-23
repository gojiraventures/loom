# Unraveled Documentary Production Layer
## Product Design Specification — Version 2

### Status
Product Definition / Design Intent

---

# 1. Purpose of This Document

This specification defines the intent, boundaries, desired capabilities, quality standards, and potential operating model for adding a sophisticated Documentary Production capability to Unraveled.

It intentionally does **not** prescribe the final technical architecture.

Unraveled already contains a substantial agent orchestration platform, research institution, RACI dispatch system, job pipeline, multi-LLM router, knowledge graph, citation integrity layer, media systems, editorial pipeline, distribution system, and administrative environment.

Those foundations should be leveraged wherever they naturally apply.

The implementation system should determine:

- final agent roster
- agent responsibilities
- orchestration strategy
- job structure
- schemas
- APIs
- provider integrations
- data models
- production workflow
- timeline representation
- editing integrations
- rendering infrastructure
- model selection
- human approval points

The purpose of this document is to establish **what we are trying to build and why**, while allowing the existing Unraveled agent-system expertise to determine the best way to build it.

---

# 2. Product Vision

Unraveled should be able to transform its validated investigations into premium documentary and video content without weakening the research process that produced the underlying knowledge.

The platform should evolve from:

**Research Institution**

into:

**Research Institution + Editorial Department + Documentary Production Department + Distribution Department**

Each department serves a different purpose.

### Research determines:

> What can responsibly be said?

### Editorial determines:

> How should that knowledge be expressed in written form?

### Documentary Production determines:

> How should that knowledge be experienced as a visual and audio story?

Production is downstream of Research.

It is not part of Research.

---

# 3. Fundamental Product Boundary

## Documentary Production is additive to Core Research.

This is a non-negotiable design principle.

The existing Unraveled Research institution must remain focused on:

- claims
- evidence
- sources
- competing interpretations
- cross-validation
- adversarial debate
- convergence
- uncertainty
- factual integrity
- responsible conclusions

The Production institution should **consume those results**.

Production agents should not become participants in ordinary core research sessions simply because a documentary may eventually be created from the investigation.

Production may call upon Research when additional information is needed.

The relationship should conceptually be:

> **Production requests research support.  
> Research performs research.  
> Research returns validated findings.  
> Production consumes them.**

This preserves institutional separation.

---

# 4. Existing Unraveled Foundations

The Documentary layer should be designed with the assumption that Unraveled already contains valuable infrastructure including:

- specialist research agents
- RACI dispatch
- parallel research
- cross-validation
- adversarial debate
- convergence analysis
- structured findings
- synthesis
- editorial review
- citations
- source lineage
- topic dossiers
- Knowledge Hub
- people/entity/institution relationships
- Media Library
- model routing
- cost tracking
- provider abstraction
- job processing
- Content Health
- distribution workflows
- social production
- image generation
- analytics
- service health

The new Production system should extend these foundations rather than creating a disconnected second platform.

However, reuse should occur because the underlying capability is appropriate—not merely because it already exists.

---

# 5. Primary Product Goal

The desired end state is:

> **A completed Unraveled investigation can be transformed into a professionally prepared documentary project requiring primarily creative finishing rather than manual research, sourcing, scripting, and assembly.**

The system should automate much of the work traditionally performed by:

- documentary producers
- research assistants
- archival researchers
- footage researchers
- scriptwriters
- story producers
- asset coordinators
- music supervisors
- assistant editors
- motion-production coordinators

Human effort should increasingly concentrate on:

- editorial judgment
- factual judgment
- storytelling
- performance
- pacing
- aesthetics
- sound
- final edit
- publication decisions

---

# 6. Production Should Use the Research Corpus, Not Merely the Article

A documentary should not simply be an article converted to speech.

Production should be able to use:

- validated findings
- major findings
- unexpected findings
- convergence analysis
- dissenting findings
- adversarial debate
- advocate arguments
- skeptic arguments
- open questions
- citations
- primary sources
- entities
- people
- institutions
- locations
- chronology
- Knowledge Graph relationships
- article synthesis
- editorial conclusions

The article is one useful interpretation of the investigation.

The documentary may find a different narrative emphasis.

For example, a finding occupying two paragraphs in an article may deserve ninety seconds of screen time because the surviving evidence is visually extraordinary.

Production should have that freedom.

---

# 7. Supplemental Research

Documentary production may expose gaps that were unimportant during the original investigation.

Examples include:

- exact appearance of a historical location
- identifying a person in archival footage
- determining whether footage actually depicts an event
- precise chronology
- pronunciation
- uniform or equipment details
- provenance of a photograph
- visual explanation of a scientific process
- historical context needed for narration
- archive identification
- missing biographical information

Production should be able to submit formal requests back to the Research institution.

A Production agent should **not independently rewrite canonical Unraveled knowledge** based on supplemental discoveries.

If Production uncovers something potentially important to the investigation itself, it should be capable of being routed back through appropriate Research and integrity processes.

---

# 8. Documentary Studio

Unraveled should gain a first-class Production environment within Admin.

Conceptually:

## Production

Possible surfaces could include:

**Documentary Studio**

**Episodes**

**Asset Research**

**Host Studio**

**Audio / Score**

**Visual System**

**Production Health**

Exact naming and information architecture should be determined during implementation.

The important principle is that Production should feel like a legitimate additional department of Unraveled rather than a collection of utility buttons.

---

# 9. Production Project

Each documentary should exist as a distinct production project connected to an underlying Unraveled investigation.

A project should conceptually understand:

- underlying research
- driving question
- intended story
- target runtime
- format
- audience
- episode structure
- scenes
- script
- hosts
- dialogue
- narration
- evidence
- media
- archival footage
- generated material
- graphics
- music
- sound
- rights
- production status
- review status
- final outputs

---

# 10. Story Development

The Production system should determine the strongest narrative form for each investigation.

Possible structures may include:

- mystery → investigation → evidence → conclusion
- chronology
- claim → evidence → challenge → surviving evidence
- competing theories
- advocate vs skeptic
- historical origin → evolution → modern belief
- discovery → controversy → modern understanding
- convergence across disciplines
- source genealogy
- mythology vs documentary record

The system should not force every investigation into the same formula.

However, Unraveled documentaries should develop a recognizable storytelling grammar.

---

# 11. Spoken Documentary Writing

The Documentary layer should produce writing specifically intended for performance.

It should not merely summarize or read the article.

Spoken narration/dialogue should generally be:

- conversational
- intelligent
- precise
- visual
- concise
- curious
- skeptical without being dismissive
- open without being credulous
- comfortable admitting uncertainty
- resistant to sensationalist phrasing

The underlying editorial principle remains:

> Follow the evidence wherever it leads without requiring either the conventional explanation or extraordinary explanation to win.

---

# 12. Evidence Before Illustration

A foundational documentary rule should be:

> **When authentic evidence exists, show authentic evidence.**

If there is an original document, show it.

If there is an actual artifact, show it.

If historical photography exists, use it.

If authentic footage exists, use it.

If scientific data exists, visualize the real data.

Generated media should not replace authentic evidence merely because generated media looks more dramatic.

---

# 13. Visual Evidence Categories

Production should maintain explicit conceptual distinctions between visual types.

Possible classifications include:

### Primary Evidence
Original documents, artifacts, photographs, recordings, scientific data, historical records or other material directly connected to the claim.

### Historical Context
Authentic imagery or footage of the people, places, institutions, period or technologies being discussed.

### Contextual B-Roll
Authentic imagery that creates context but is not being represented as evidence.

### Explanatory Graphic
Maps, timelines, graphs, dossiers, diagrams, citations, relationships and other explanatory visualization.

### Reconstruction
A visual recreation based on known information.

### Speculative Reconstruction
A visual representation of a hypothesis or disputed event.

### Generated Atmosphere
AI imagery used for mood, transition or abstraction rather than evidence.

### Host
Presenter footage.

The implementation system should determine the final taxonomy and metadata.

---

# 14. Visual Integrity

Unraveled should never accidentally present illustration as evidence.

Production QA should be capable of identifying or flagging:

- wrong person
- wrong location
- wrong era
- wrong artifact
- wrong historical event
- incorrect technology
- incorrect uniforms
- anachronistic architecture
- misleading maps
- generated imagery contradicting known facts
- stock footage being represented as historical evidence
- questionable provenance
- visual implication stronger than the actual evidence supports

Generated reconstructions should be labeled where appropriate.

---

# 15. External Media Resource Ecosystem

Unraveled should eventually support an extensible **Media Source Registry**.

The goal is not to depend on one stock provider.

The platform should understand that sources have different:

- content strengths
- access methods
- licensing
- attribution requirements
- commercial restrictions
- provenance quality
- API capabilities
- reliability

The following are **candidate sources**, not mandatory implementation choices.

The implementation system should evaluate each source's current technical and contractual suitability before integration.

---

# 16. Priority Open / Free Media Sources

## Wikimedia Commons

Extremely important for historical photography, artifacts, people, locations, diagrams, maps and cultural objects.

Commons accepts freely licensed or public-domain media rather than non-commercial-only material. Individual license terms still matter; some assets require attribution and/or ShareAlike compliance. Its MediaWiki API exposes image metadata that can assist with attribution and rights processing.

**Suggested value:** Very High  
**Potential integration:** API  
**Commercial use:** Often yes, subject to individual license

---

## U.S. National Archives — NARA

Potentially one of Unraveled's most valuable documentary resources for military, intelligence, Cold War, government, space, UFO/UAP, scientific and political subjects.

NARA's Catalog API exposes archival metadata and digital objects including images/video and extracted text. U.S. federal-government works are generally treated as public domain in the United States, but **not every item held by NARA is public domain**, so rights must still be evaluated.

**Suggested value:** Essential  
**Potential integration:** API  
**Commercial use:** Often yes for federal works; verify record

---

## Library of Congress

Exceptional for historical photographs, films, maps, newspapers, posters, manuscripts and other archival material.

LOC provides JSON/YAML APIs across much of its digital collection and publishes curated Free to Use and Reuse sets. However, material appearing on LOC.gov is not automatically copyright-free, so rights information must remain part of selection.

**Suggested value:** Essential  
**Potential integration:** API  
**Commercial use:** Strong source when rights permit

---

## Smithsonian Open Access

Excellent for archaeology, anthropology, ancient objects, science, aviation, technology, natural history, art and 3D assets.

Smithsonian Open Access provides an API and data feeds. Assets specifically designated CC0 may be used for commercial purposes without Smithsonian permission or fee, although third-party rights can still exist.

**Suggested value:** Essential  
**Potential integration:** API  
**Commercial use:** Yes for CC0 items

---

## DVIDS

Extremely valuable for modern and historical U.S. military imagery/video.

The DVIDS API exposes more than 1.8 million DoD public-media assets. DVIDS states that its media is produced by U.S. DoD or federal agencies and is public domain unless another copyright status is indicated.

**Suggested value:** Very High  
**Potential integration:** API  
**Commercial use:** Generally yes, subject to notices and no implied endorsement

---

## NASA

Important for astronomy, Moon, planets, asteroids, satellites, Earth observation, spacecraft and space history.

NASA media can generally be used editorially, including within commercial publications, but additional considerations apply to NASA branding, logos, identifiable people and implied endorsement.

**Suggested value:** Very High  
**Potential integration:** Search/data services should be evaluated  
**Commercial use:** Frequently usable with conditions

---

## Europeana

A powerful aggregation layer spanning thousands of European cultural institutions.

Europeana offers Search, Record and IIIF APIs and exposes rights statements through its records. The rights field can therefore potentially become part of automated commercial-use filtering.

**Suggested value:** Very High  
**Potential integration:** API  
**Commercial use:** Depends on individual item's rights statement

---

## Getty Open Content Program

This is **Getty Museum / Getty Research Institute Open Content**, not the commercial Getty Images news/stock library.

Getty's Open Content Program now includes more than 160,000 images of public-domain art and archival material made available under CC0. Getty explicitly permits commercial reuse of qualifying Open Content material.

**Suggested value:** High for ancient/art/history subjects  
**Potential integration:** Open-data services should be evaluated  
**Commercial use:** Yes for designated Open Content

---

## Art Institute of Chicago Open Data / IIIF

Useful for art history, mythology, symbolism and historical cultural material.

Its API can explicitly filter artworks by public-domain status and provides IIIF image access.

**Suggested value:** Medium–High  
**Potential integration:** API / IIIF  
**Commercial use:** Use qualifying public-domain material

---

## Cleveland Museum of Art Open Access

CMA provides an Open Access API with tens of thousands of artwork records and images available for unrestricted commercial and noncommercial use under its Open Access program.

**Suggested value:** Medium–High  
**Potential integration:** API  
**Commercial use:** Yes for qualifying Open Access assets

---

## Rijksmuseum

Potentially excellent for European history, archaeology, religious imagery, maps and cultural history.

The Rijksmuseum provides extensive open data services, search APIs and IIIF access. Much of the collection is offered under Public Domain, CC0 or CC BY terms, with restrictions identified where they apply.

**Suggested value:** High  
**Potential integration:** API / IIIF  
**Commercial use:** Yes where rights indicate PD/CC0/appropriate CC

---

## Openverse

Potentially useful as a **cross-provider discovery layer**.

Openverse provides API access to hundreds of millions of openly licensed images and audio files. Importantly, Openverse itself warns that users should verify the license at the original source.

**Suggested value:** High for discovery  
**Potential integration:** API  
**Commercial use:** License-dependent; original-source verification required

---

## Pexels

Useful primarily for authentic contemporary contextual B-roll rather than historical evidence.

Pexels provides a free API covering photos and video. Its content license permits free commercial use, although API integrations have additional attribution/linking expectations and third-party trademarks/publicity issues can still apply.

**Suggested value:** High for B-roll  
**Potential integration:** API  
**Commercial use:** Yes under Pexels terms

---

## Pixabay

Useful for general stock imagery/video and potentially audio resources.

Pixabay's Content License allows free use and modification, including commercial creative use, subject to restrictions such as standalone redistribution. Its public API currently exposes royalty-free images and video.

**Suggested value:** Medium–High  
**Potential integration:** API for image/video  
**Commercial use:** Yes subject to Content License

---

# 17. Conditional / Supplemental Free Sources

Some sources are extremely valuable but should not necessarily be treated as automatic commercial-clearance sources.

## Internet Archive / Prelinger

Potential treasure trove for vintage film, educational material, government film, radio and ephemera.

Rights vary dramatically by item.

The system should **never assume that something being hosted by Internet Archive makes it public domain**.

This should be treated as a research/discovery source with rights verification.

---

## Flickr / Flickr Commons

Potentially valuable for historical photography and institutional collections.

Individual licenses and institutional rights statements must be respected.

Flickr's developer guidance specifically requires applications to respect the rights and licenses chosen by contributors.

---

## New York Public Library Digital Collections

Excellent collection, particularly for public-domain historical imagery.

However, as of August 2026 the old NYPL Digital Collections API was deprecated, with no public replacement announced, and its prior API terms required commercial API users to contact NYPL. It remains valuable as a manual/source research collection but should not currently be assumed to be an API integration target.

---

## Unsplash

Useful for premium contemporary still photography.

The underlying Unsplash license allows many commercial uses, but its API has stricter integration guidelines, including attribution requirements and an expectation of non-automated high-quality experiences. This may make it less suitable for unrestricted automated asset mining than Pexels.

---

# 18. Paid / Commercially Licensable Media Sources

Unraveled should also support premium sources when free/open material is not adequate.

These should conceptually be available through a **commercial asset marketplace layer** rather than forcing the Production system to settle for weak free footage.

## Pond5

Particularly compelling for Unraveled because it combines:

- footage
- archival footage
- music
- sound effects
- images
- motion graphics
- 3D material

Pond5 offers an API partnership program and royalty-free licensing for most content with worldwide/perpetual usage, although some editorial/archive footage has more specific distribution restrictions.

**Suggested priority:** Very High

---

## Shutterstock

Shutterstock provides an established API that supports searching, previewing, licensing and downloading media inside third-party applications.

**Suggested priority:** High

---

## Adobe Stock

Adobe provides APIs for searching, retrieving metadata, determining license status, licensing and downloading Stock assets.

This may be particularly useful if the final Production workflow remains Adobe-centric.

**Suggested priority:** High

---

## Storyblocks

Strong candidate for reusable B-roll, backgrounds, footage and other general production assets.

Storyblocks currently uses royalty-free licensing with commercial coverage dependent on subscription/license type.

The implementation system should determine whether an appropriate official partner/integration path is available.

---

## Artlist

Potentially valuable because one subscription ecosystem includes:

- music
- sound effects
- footage
- templates
- AI assets

Artlist's Pro licensing covers broad professional use, with projects published while properly licensed remaining covered according to its license terms.

The implementation system should evaluate whether direct integration, enterprise partnership or managed licensing makes the most sense.

---

## Envato Elements

Potentially useful for:

- stock video
- motion templates
- sound effects
- music
- graphics
- fonts

Envato currently advertises lifetime commercial licensing for assets downloaded/generated under qualifying plans.

---

## AP Archive

Potential premium source for historically important news footage and audio.

AP offers more than two million historical video stories dating back to 1895 and provides licensing specifically for documentaries and other productions.

This should be viewed as a **premium evidence source**, not ordinary stock.

---

## Reuters Connect

Potential premium source for major historical and contemporary news imagery/video.

Reuters Connect provides direct licensing of pictures and archive footage, with commercial/editorial terms varying by plan and asset.

---

# 19. Source Selection Philosophy

The Production system should not simply ask:

> Which provider has a result?

It should ask:

> What is the strongest legitimate visual available for this particular storytelling need?

A reasonable conceptual priority might be:

**Primary evidence**

→ **original institutional/archive source**

→ **historically authentic contextual media**

→ **quality licensed stock**

→ **generic contextual footage**

→ **explanatory graphics**

→ **AI reconstruction**

The implementation system should determine the actual ranking logic.

---

# 20. Media Provenance

Every production asset should retain meaningful provenance.

Conceptually useful fields include:

- source
- original URL
- creator
- asset title
- description
- date
- location
- subjects
- related entities
- license
- commercial-use status
- attribution
- restrictions
- original-source verification
- evidence category
- historical-confidence rating
- AI/generated status
- episode usage
- scene usage
- acquisition date
- license snapshot/history

This becomes the visual equivalent of citation lineage.

---

# 21. Media Vision Analysis

A particularly important new capability should be an agent/system capable of **actually examining candidate image and video assets**, not merely trusting filenames or search descriptions.

This capability should potentially:

- view candidate images
- inspect candidate videos
- understand the visual contents
- identify people/objects/locations where possible
- compare content to the production need
- determine relevant sections of long clips
- identify usable in/out ranges
- find multiple potentially useful moments within one clip
- determine whether a clip really supports the narration
- identify shot types
- assess visual quality
- assess historical usefulness
- assess whether overlays/text are present
- detect problematic AI artifacts
- identify repetitive material
- identify shots useful for transitions
- identify shots useful as evidence
- identify shots useful only as atmosphere
- rank candidates

For video, the output may conceptually identify:

**00:32–00:41 — strong exterior establishing shot**

**01:12–01:21 — speaker visible, relevant statement**

**03:42–03:49 — close-up of original equipment**

**05:16–05:24 — weak/repetitive, do not use**

The purpose is to turn long archival clips into **usable editorial material**, not merely downloaded files.

---

# 22. Asset Ranking

Candidate media should potentially be scored against factors such as:

- relevance
- evidentiary value
- provenance quality
- historical accuracy
- temporal match
- geographic match
- person/object match
- visual quality
- resolution
- composition
- motion quality
- uniqueness
- rights confidence
- editing flexibility
- brand suitability
- ambiguity
- risk of misleading the viewer

The implementation system should determine whether these are scores, classifications, confidence values, ranking models or a different system entirely.

---

# 23. Suggested Production Agent Institution

The following agent roster is a **suggested starting point**, not an implementation mandate.

The existing Unraveled orchestration system should determine whether responsibilities should be:

- separate agents
- combined agents
- agent modes
- tools
- services
- sub-agents
- deterministic jobs

The important point is that the **responsibilities exist**.

---

## 1. Executive Producer / Production Showrunner

### Purpose
Accountable for the documentary as a complete story.

### Potential responsibilities
- define the episode's central question
- maintain editorial intent
- determine runtime
- approve story direction
- resolve competing production recommendations
- maintain pacing and tone
- ensure the finished documentary serves the investigation

### Works with
Story Architect, Research Liaison, Scriptwriter, Visual Director, Host Director, Music Supervisor and Production QA.

This may logically be the Accountable role within a Production RACI.

---

## 2. Research Liaison

### Purpose
Maintain the boundary between Production and Core Research.

### Potential responsibilities
- understand existing findings
- identify research gaps exposed by production
- formulate supplemental research requests
- route those requests to the appropriate Research process
- receive validated responses
- prevent Production agents from casually inventing facts

### Works with
Core Research agents, Executive Producer, Evidence Planner, Scriptwriter and Visual Authenticity.

This agent should **not become a default member of Core Research sessions**.

It represents Production at the institutional boundary.

---

## 3. Documentary Story Architect

### Purpose
Turn the research corpus into a compelling visual narrative.

### Potential responsibilities
- discover the strongest story structure
- define acts/sequences
- determine reveal order
- identify tension
- determine where advocate/skeptic conflict belongs
- prioritize high-impact findings
- identify the emotional/intellectual progression of the viewer

### Works with
Executive Producer, Scriptwriter, Evidence Planner and Research Liaison.

---

## 4. Documentary Scriptwriter

### Purpose
Write high-quality spoken documentary narration.

### Potential responsibilities
- convert research into natural spoken language
- preserve nuance
- establish hooks
- manage transitions
- avoid article-style prose
- integrate citations/evidence naturally
- maintain Unraveled voice
- avoid sensationalism

### Works with
Story Architect, Research Liaison, Host Dialogue Writer and Production Editor.

---

## 5. Host Dialogue / Conversation Writer

### Purpose
Write the conversational material for the two-host format.

### Potential responsibilities
- transform research disagreement into intelligent dialogue
- prevent exposition dumps
- differentiate the personalities
- create natural interruptions/questions
- allow hosts to challenge each other
- avoid fake conflict
- preserve specific evidence
- end sequences with forward momentum

### Works with
Scriptwriter, Host Director, Story Architect and Research Liaison.

---

## 6. Evidence-to-Visual Planner

### Purpose
Determine what the viewer should see for each major claim or story beat.

### Potential responsibilities
- map narration/dialogue to visual needs
- determine when primary evidence is required
- identify maps/charts/documents
- specify archival needs
- identify reconstruction needs
- identify visual gaps
- prevent generic B-roll from replacing evidence

### Works with
Media Scout, Vision Analyst, Motion Graphics Director, Reconstruction Director and Research Liaison.

---

## 7. Archive & Media Scout

### Purpose
Search external media ecosystems.

### Potential responsibilities
- query appropriate archives
- search commercial providers
- search existing Media Library
- create candidate asset pools
- prioritize strong original sources
- retrieve relevant metadata
- broaden or narrow searches intelligently

### Works with
Evidence Planner, Media Vision Analyst and Rights/Provenance Agent.

---

## 8. Media Vision Analyst / Footage Editor

### Purpose
Actually inspect and understand candidate visual assets.

This is a critical role.

### Potential responsibilities
- examine images
- examine video
- identify what actually appears
- identify usable sections
- mark candidate time ranges
- identify visual highlights
- identify multiple shots within long footage
- score and rank candidates
- classify evidence vs context vs B-roll
- flag irrelevant or misleading material
- identify strong visual transitions

### Works with
Media Scout, Evidence Planner, Visual Authenticity Agent and Timeline Assembly Agent.

This role should prevent the system from operating like a text-only stock search engine.

---

## 9. Rights & Provenance Agent

### Purpose
Protect commercial usability and preserve media lineage.

### Potential responsibilities
- interpret asset rights metadata
- identify commercial restrictions
- preserve required attribution
- identify ShareAlike requirements
- identify editorial-only restrictions
- flag ambiguous material
- preserve evidence of licensing
- prevent unknown-rights assets from silently entering production

### Works with
Media Scout, Media Vision Analyst and Production QA.

---

## 10. Visual Authenticity Agent

### Purpose
Ensure visual truthfulness.

### Potential responsibilities
- confirm identity
- check location
- check historical period
- detect anachronisms
- compare asset metadata to narration
- distinguish original vs reproduction
- flag stock footage masquerading as an event
- evaluate generated historical reconstruction

### Works with
Research Liaison, Media Vision Analyst, Evidence Planner and Reconstruction Director.

---

## 11. Reconstruction Director

### Purpose
Manage AI-generated visual reconstruction.

### Potential responsibilities
- decide when reconstruction is appropriate
- ground reconstruction in known facts
- establish visual constraints
- maintain distinction between established and speculative imagery
- generate/review reconstruction prompts
- preserve provenance of generated material
- ensure required disclosure/labels are present

### Works with
Evidence Planner, Visual Authenticity Agent and Virtual Cinematographer.

---

## 12. Host / Performance Director

### Purpose
Own the recurring host experience.

### Potential responsibilities
- maintain host personalities
- direct conversational tone
- determine host appearances
- determine emotional performance
- avoid uncanny or repetitive host behavior
- maintain wardrobe/personality continuity
- maintain conversational chemistry

### Works with
Dialogue Writer, Cinematographer, Voice Supervisor and Executive Producer.

---

## 13. Virtual Cinematographer / Continuity Director

### Purpose
Create the impression that the hosts inhabit a real premium production environment.

### Potential responsibilities
- establish visual grammar
- maintain studio consistency
- define camera positions
- maintain lighting
- maintain lens perspective
- maintain wardrobe
- maintain eyelines
- maintain host positions
- preserve set geography
- prevent generated shots from feeling disconnected

### Works with
Host Director, Reconstruction Director and Timeline Assembly.

---

## 14. Voice & Dialogue Supervisor

### Purpose
Own spoken performance quality.

### Potential responsibilities
- manage recurring voices
- maintain pronunciation
- maintain pacing
- manage pauses
- control emphasis
- maintain consistency between generated sessions
- prevent robotic dialogue
- manage two-person conversational rhythm

### Works with
Host Director, Dialogue Writer and Audio Post.

---

## 15. Music Supervisor / Composer

### Purpose
Own the emotional score of the documentary.

### Potential responsibilities
- create an episode sonic brief
- determine musical tone by scene
- maintain recurring Unraveled motifs
- identify where no music is more effective
- generate/source score
- manage tension/release
- identify transitions/stings
- ensure dialogue remains dominant

### Works with
Executive Producer, Story Architect, Sound Designer and Timeline Assembly.

---

## 16. Sound Designer / Audio Post Director

### Purpose
Create premium audio beyond speech and music.

### Potential responsibilities
- atmospheric sound
- archival audio
- transitions
- impacts
- subtle design
- room/studio sound
- dialogue treatment
- music ducking
- scene transitions
- mix intent

### Works with
Music Supervisor, Voice Supervisor and Timeline Assembly.

---

## 17. Motion Graphics / Knowledge Visualization Director

### Purpose
Turn Unraveled's structured data into a distinct visual storytelling system.

### Potential responsibilities
- timelines
- maps
- relationship graphs
- entity dossiers
- document reveals
- quotation treatments
- evidence labels
- charts
- convergence visuals
- source genealogy
- advocate vs skeptic comparisons

### Works with
Knowledge Hub, Evidence Planner, Story Architect and Timeline Assembly.

---

## 18. Timeline Assembly / Assistant Editor Agent

### Purpose
Turn approved production materials into a coherent rough production.

### Potential responsibilities
- place narration
- place dialogue
- place host shots
- place media
- choose approved clip ranges
- place graphics
- place music
- preserve scene structure
- identify gaps
- produce editorial handoff material

### Works with
essentially every Production department.

---

## 19. Production Editor / QA Agent

### Purpose
Review the documentary as a viewer/editor rather than as a research agent.

### Potential responsibilities
- pacing
- repetition
- clarity
- weak exposition
- visual monotony
- unsupported drama
- excessive AI imagery
- host overuse
- awkward dialogue
- audio imbalance
- scene length
- redundant conclusions
- misleading presentation

### Works with
Executive Producer and all Production departments.

---

# 24. Two-Host Format

The current Unraveled podcast already provides a useful conceptual foundation:

### Host
Authoritative, narrative-driving, broad-perspective.

### Co-Host
Analytical, skeptical, precision-oriented.

Rather than discarding that concept, the Documentary system should explore making these two personalities the recurring faces of the channel.

However, they should evolve beyond the current simple:

**Host:** line

**Co-Host:** line

audio structure.

The goal should be the feeling of a sophisticated conversation between two intelligent people who approach evidence differently.

---

# 25. Host Roles

The two hosts should not become cartoon versions of:

**Believer vs Debunker.**

A better distinction may be:

### Host / Investigator

Drawn toward patterns, convergence, historical context and the larger question.

Comfortable entertaining unusual possibilities.

Drives the story forward.

### Co-Host / Analyst

Drawn toward methodology, provenance, alternative explanations and evidentiary weakness.

Does not dismiss unusual possibilities.

Forces the story to earn its conclusions.

The result should feel like two intellectually serious collaborators.

Sometimes they disagree.

Sometimes they surprise each other.

Sometimes the skeptic finds the strange evidence more compelling.

Sometimes the investigator concludes that a popular mystery collapses under scrutiny.

That flexibility is important.

---

# 26. Premium Studio Environment

The hosts should inhabit a **consistent virtual production environment**.

The desired visual standard is closer to premium modern podcast/documentary cinematography than a generic talking AI avatar.

Modern Wisdom is a useful reference for the **production feeling**:

- intimate
- cinematic
- premium
- shallow depth of field
- controlled lighting
- strong practical lights
- visually rich but restrained
- multiple angles
- conversational

The intention is inspiration from premium podcast cinematography, not imitation of another show's set or identity.

---

# 27. Multi-Camera Visual Grammar

The virtual studio should feel as though a real camera crew shot it.

Potential recurring shots may include:

### Master Two-Shot
Both hosts.

### Host A Close-Up

### Host B Close-Up

### Three-Quarter Host A

### Three-Quarter Host B

### Over-the-Shoulder

### Side/Profile Angle

### Detail / Environmental Shot
Hands, desk, artifact, monitor, source document, etc.

The implementation system should determine how many camera setups are required and how host consistency is achieved.

The important requirement is:

> **Changing camera angle should feel like editing coverage from one real conversation, not generating unrelated avatar clips.**

---

# 28. Studio Continuity

The Production system should maintain a persistent **show bible** for the host environment.

Potential elements include:

- set layout
- host seating
- host appearances
- clothing
- props
- desk/table
- microphones
- lighting
- background
- screens
- practical lights
- camera geography
- lens feeling
- depth of field
- grading
- host eye-lines
- framing rules

Consistency is more important than constantly reinventing the studio.

Over time the environment itself should become part of the Unraveled identity.

---

# 29. Relationship to the Existing Podcast System

The current podcast pipeline should be treated as an early prototype of a larger conversational-content capability.

Current strengths worth preserving include:

- two complementary hosts
- dialogue rather than monologue
- use of synthesized research
- advocate/skeptic material
- open questions
- specific evidence
- automated voice generation
- dossier-level generation

The current implementation should not constrain the new Product design.

Potential future relationship:

**Research**

→ **Conversational Story Layer**

which can produce:

**Audio Podcast**

and/or

**Visual Studio Conversation**

and/or contribute segments to:

**Full Documentary**

This could allow the same host identities and conversational intelligence to exist across multiple formats.

The implementation system should determine whether these outputs share scripts, scene plans, dialogue structures or merely common character identities.

---

# 30. Host Usage Within Documentary

The entire documentary should not necessarily occur inside the studio.

A premium Unraveled episode may move among:

- host discussion
- narration
- original evidence
- documents
- maps
- archival footage
- graphics
- location footage
- scientific visualizations
- reconstruction
- host reactions
- debate
- conclusion

The studio provides familiarity and personality.

It should not become a visual prison.

---

# 31. Music and Sonic Identity

Unraveled should develop a recognizable sonic identity alongside its visual identity.

Music should not simply be "mysterious background music."

The Production system should understand the emotional purpose of the score.

Potential functions include:

- curiosity
- discovery
- wonder
- danger
- doubt
- historical scale
- intellectual tension
- revelation
- ambiguity
- emotional release
- unresolved conclusion

---

# 32. Musical Brief / Score Map

Each documentary should potentially receive an audio/score brief.

For example:

### Episode Sonic Palette

**Foundation**

Sparse analog synthesis + low strings + restrained percussion.

**Historical sequences**

Textural organic instruments.

**Evidence sequences**

Minimal pulse.

**Skeptical challenge**

Music reduces rather than becomes ominous.

**Major convergence**

Controlled lift, not blockbuster triumph.

**Ending**

Open harmonic resolution rather than a "mystery solved" cadence.

This brief should then inform music creation and selection throughout the episode.

---

# 33. Scene-Level Music Planning

Music may be treated similarly to visual assets.

A scene should be capable of having an intended musical function such as:

- none
- ambient bed
- investigative pulse
- tension
- wonder
- discovery
- emotional
- transitional
- rhythmic montage
- closing motif

The Music Supervisor should be able to map the episode's emotional arc and identify where recurring themes should return.

---

# 34. Suno as a Candidate Music Engine

Suno is now a serious candidate for original score generation because it has an official API platform.

As of September 2026, Suno provides an API for programmatic music generation. Songs properly created/downloaded under qualifying paid tiers receive commercial-use rights, including film/video usage. Suno explicitly notes that commercial-use rights do not necessarily guarantee that copyright protection will vest in the resulting work.

Suno should therefore be considered a **potential original-scoring provider**, not necessarily a permanent dependency.

The system should preserve:

- generated track
- prompt/brief
- provider
- model
- generation date
- commercial-rights status
- download/license evidence
- episode usage

---

# 35. Additional Music / SFX Sources

## YouTube Audio Library

Useful free option for YouTube production.

YouTube states that Audio Library tracks/SFX are copyright-safe for YouTube and can be used in monetized videos, with attribution required for certain Creative Commons tracks. YouTube warns that it cannot guarantee equivalent rights issues outside YouTube.

---

## Openverse Audio

Potential discovery source for Creative Commons/public-domain audio.

License must be verified at original source.

---

## Freesound

Excellent source for environmental sound, historical-style effects, field recordings and unusual SFX.

The Freesound API exposes Creative Commons license metadata, including CC0, Attribution and Attribution-NonCommercial. However, commercial use of the **API itself** requires a commercial agreement with Freesound/UPF.

This may still be worth pursuing.

---

## Pixabay

Candidate source for royalty-free music/SFX as well as visual assets under its Content License. The implementation system should verify which audio assets and access methods best support automated workflows.

---

## Artlist

Strong premium music/SFX option with broad professional licensing.

---

## Epidemic Sound

Strong premium library for music and sound effects. Epidemic states that its subscription licensing covers online uses including YouTube, social platforms, podcasts and websites according to the selected subscription.

---

## Pond5

Could potentially provide music, sound effects and archival media through the same commercial ecosystem as visual footage.

---

# 36. Sound Design

Premium documentary audio requires more than narration plus music.

Production should support intentional use of:

- room ambience
- environmental ambience
- archival sound
- impacts
- subtle transitions
- document handling
- map/UI sounds
- atmospheric textures
- restrained cinematic effects
- location-specific audio
- silence

Sound should reinforce credibility rather than turn the documentary into a movie trailer.

---

# 37. Original Historical Audio

When authentic audio exists, it may be more valuable than music.

Examples:

- government recordings
- speeches
- interviews
- radio broadcasts
- mission audio
- military recordings
- hearings
- press conferences
- historical news audio

These should be treated similarly to archival visual evidence, including provenance and licensing.

AP's audio archive, for example, contains nearly a century of licensable historical recordings.

---

# 38. Knowledge Graph as Motion Storytelling

The existing Knowledge Hub should become a major competitive advantage for documentary production.

Relationships already known to Unraveled may become:

- animated networks
- provenance trees
- institutional relationships
- funding relationships
- chronology chains
- influence maps
- source genealogies
- belief propagation
- theory evolution

Example:

**Jacques Vallée**

→ **J. Allen Hynek**

→ **Project Blue Book**

→ **U.S. Air Force**

→ **Robertson Panel**

→ **CIA**

This should not have to be rebuilt manually for video if the Knowledge system already understands the relationship.

---

# 39. Convergence as Visual Language

The Production system should be able to visually communicate where evidence:

**CONVERGES**

**CONFLICTS**

**REMAINS WEAK**

**IS UNRESOLVED**

The exact internal convergence score does not necessarily need to be exposed to viewers.

However, Unraveled's cross-disciplinary approach should become part of its documentary identity.

---

# 40. Adversarial Debate as Story Material

The existing research debate layer may produce some of the strongest documentary material.

Potential sequence:

### THE CASE FOR

Strongest surviving evidence supporting the hypothesis.

### THE PROBLEM

Strongest challenge.

### WHAT SURVIVES

Evidence remaining after adversarial scrutiny.

This should use authentic research disagreement rather than manufactured television conflict.

---

# 41. AI Reconstruction Policy

AI-generated imagery/video is appropriate where:

- historical footage cannot exist
- reconstruction aids understanding
- a hypothesis needs visualization
- an abstract concept needs representation
- atmospheric transitions are required
- the host/studio is being generated

AI should not be used to manufacture evidence.

Where historical/scientific accuracy matters, generated scenes should be constrained by the underlying research.

The ideal principle is:

> **Evidence-grounded reconstruction rather than plausible-looking invention.**

---

# 42. Human Review

The system should automate work without eliminating responsibility.

Human review should remain available wherever decisions materially affect:

- factual integrity
- rights
- legal risk
- story interpretation
- host performance
- historical accuracy
- generated imagery
- final edit
- publication quality

Users should be able to:

- approve
- reject
- regenerate
- replace
- lock
- revise
- reorder

major production choices.

---

# 43. Scene-Level Production Model

A scene should conceptually bring together:

- narrative purpose
- script
- host dialogue
- claims
- research findings
- citations
- visual plan
- media
- selected clip ranges
- graphics
- narration
- dialogue audio
- music
- sound design
- timing
- status
- review
- provenance

A producer/editor should be able to understand:

> Why does this scene exist?

and:

> What evidence supports what it says?

---

# 44. Rough Assembly

The Documentary Production layer should ultimately be capable of converting approved decisions into an editable rough assembly.

The objective is not an automatically published final video.

The objective is:

> **Give a skilled human editor an intelligently prepared documentary rather than an empty timeline.**

A rough assembly may contain:

- final or near-final narration
- host dialogue
- host footage
- selected archival clip ranges
- photographs
- documents
- graphics
- reconstruction
- score
- sound
- captions
- scene structure
- editorial notes
- source information

The implementation system should determine the appropriate internal representation and editing-platform integrations.

---

# 45. Unraveled Should Own Production Intent

The product should not become fundamentally dependent on one editing application.

Conceptually Unraveled should own:

- episode
- scene
- shot
- timing
- asset assignment
- audio assignment
- graphics assignment
- production intent

From that information it may eventually be possible to produce outputs for:

- Premiere
- After Effects
- Resolve
- Final Cut
- review video
- web player
- social formats

The implementation system should determine the actual scope.

---

# 46. Production Health

The existing Content Health concept should inspire a corresponding Production Health capability.

Potential indicators include:

### Evidence
Evidence coverage  
Primary-source coverage  
Unsupported claims  

### Media
Missing assets  
Low-quality media  
Repeated imagery  
Unverified visuals  

### Integrity
Rights confidence  
Visual authenticity  
Reconstruction labeling  
Citation-to-visual consistency  

### Story
Script completion  
Pacing  
Visual change frequency  
Host balance  
Scene duration  

### Audio
Narration completion  
Dialogue completion  
Music coverage  
Mix warnings  

### Production
Scenes ready  
Scenes blocked  
Human review required  
Rough assembly status  

The implementation system should determine which metrics are genuinely useful.

---

# 47. Production Integrity Gate

No documentary should become intellectually weaker than its source investigation simply because video rewards drama.

The Production layer should actively resist:

- sensationalism
- misleading imagery
- selective evidence
- fabricated certainty
- weak claims presented as fact
- false balance
- clickbait storytelling
- misleading reconstruction
- removing meaningful counterarguments
- ominous music being used to imply guilt or truth
- visuals suggesting evidence that does not exist

Entertainment and integrity are not mutually exclusive.

The product should prove that.

---

# 48. Reusability

Documentary production should enrich the broader Unraveled system.

A sourced or created asset may later support:

- another documentary
- a Dossier
- an article
- Knowledge Hub
- social content
- Shorts
- a podcast
- a timeline
- a promo
- future investigations

The Media Library should become progressively more valuable as Production operates.

---

# 49. Multi-Format Future

The initial target may be premium YouTube documentaries.

The underlying production intelligence should eventually support:

- 8–15 minute documentaries
- 20–40 minute investigations
- video podcasts
- audio podcasts
- YouTube Shorts
- TikTok
- Reels
- trailers
- evidence explainers
- host clips
- social debates
- visual timelines

The product should therefore think in terms of reusable:

- stories
- scenes
- conversations
- evidence
- shots
- media
- narration
- music

rather than one fixed rendered video.

---

# 50. Success Criteria

The addition should be considered successful when:

1. A completed Unraveled investigation can become a documentary project with minimal manual setup.

2. Production can access the full depth of existing Unraveled research without unnecessarily rerunning it.

3. Production remains institutionally separate from Core Research.

4. Production can formally request additional work from Research.

5. Production has its own orchestration pipeline.

6. Authentic evidence is prioritized over AI imagery.

7. External media can be discovered from open, public-domain and commercially licensable ecosystems.

8. Visual assets retain meaningful provenance and rights information.

9. The system can inspect actual images/video rather than relying only on text metadata.

10. Long footage can be analyzed to identify strong usable segments.

11. Media candidates can be meaningfully ranked.

12. Generated reconstructions cannot silently masquerade as evidence.

13. The two-host system feels like a premium recurring show rather than generic AI avatars.

14. Host/environment continuity survives across episodes.

15. The show has a recognizable multi-camera visual grammar.

16. Music is planned according to story rather than added as generic background.

17. Unraveled can generate/source commercially usable score and sound.

18. Knowledge Graph relationships contribute directly to visual storytelling.

19. Existing adversarial Research can contribute to honest on-screen intellectual tension.

20. A skilled editor receives a coherent rough production rather than a folder of disconnected assets.

21. The resulting videos feel unmistakably **Unraveled**.

---

# 51. Desired End State

From an approved Unraveled investigation:

## Create Documentary

The Production system may eventually generate a status such as:

### THE YOUNGER DRYAS RESET

**Format**  
YouTube Documentary

**Target Runtime**  
14 minutes

**Story**
Ready

**Host Dialogue**
Ready

**Narration**
Ready

**Scenes**
47

**Primary Evidence**
28 assets

**Historical Media**
39 assets

**Premium Licensed Media**
4 assets

**Graphics**
12

**AI Reconstructions**
6

**Host Sequences**
11

**Music**
7 cues

**Rights**
96% cleared

**Production Health**
Strong

**Human Review**
3 items

**Rough Assembly**
Ready

The editor begins there.

Not with an article and a blank Premiere timeline.

---

# 52. Design Mandate for the Implementation Agent

Determine the best way to implement the capabilities described in this specification using the architecture and institutional philosophy that already make Unraveled powerful.

The suggested Production agents above are **responsibility proposals**, not required architecture.

The suggested media providers are **candidate resources**, not mandatory integrations.

The suggested host format is a creative direction, not a technical constraint.

The suggested music providers are replaceable.

The implementation should:

- preserve Research/Production separation
- leverage existing Unraveled foundations
- avoid unnecessary duplication
- extend the existing agent paradigm where appropriate
- reuse RACI principles where useful
- preserve provider independence
- preserve research integrity
- treat media provenance as seriously as citation provenance
- support external Research requests without merging departments
- design Production as its own coherent pipeline
- maintain human authority
- prioritize long-term flexibility

Do not assume that previous brainstorming around specific schemas, job types, model providers, Adobe workflows or agent boundaries represents the optimal implementation.

Use this Product Design as the definition of intent.

Then determine the best architecture.

---

# Core Principle

> **Unraveled Research determines what can responsibly be said.**
>
> **Unraveled Documentary Production determines how to make people want to see, hear and understand it.**
>
> **Production may call on Research, but it does not become Research.**
>
> **Authentic evidence comes before illustration.**
>
> **AI expands the storytelling toolkit without becoming the evidence.**
>
> **The end result should feel like a premium documentary institution—not an automated YouTube content factory.**

---

# Product Delivery and Risk Principles

## Target State vs. Initial Delivery

The capabilities described in this specification represent the desired long-term Documentary Production institution.

They should not be interpreted as requirements that must all be implemented simultaneously.

The implementation system should identify the smallest sequence of capabilities capable of proving the core product thesis:

> Unraveled can transform validated research into an evidence-grounded, professionally useful documentary production package.

Development should prioritize proving the highest-risk and highest-value capabilities before expanding the breadth of the Production institution.

A likely progression may include:

### Proof Stage

Take 2–3 already-completed dossiers and demonstrate that existing Unraveled research can reliably become:

* documentary story structure
* spoken script
* visual evidence requirements
* archival searches across 2–3 serious archives
* candidate media
* visual analysis/inspection of those candidates
* ranked footage/image recommendations, associated with specific claims/scenes
* provenance
* a usable shot/timeline plan

using a small number of representative completed investigations.

### V1 — Initial Production Capability

Research → documentary story → script → real evidence/media search → media analysis/ranking → rights metadata → narration/music → rough assembly for an editor.

* script
* authentic evidence
* archival imagery/video
* media understanding
* rights metadata
* narration
* score
* graphics
* scene planning
* rough editorial assembly

A virtual host should not be required for this stage to deliver value.

### V2 — Expanded Production Capability

Add deeper automation around:

* deeper archive ecosystem / more media providers
* reusable media library intelligence
* graphics automation
* improved soundtrack/sound design
* better timeline automation
* knowledge visualization
* production assembly
* media reuse

### V3 — Advanced Show Format

Add the persistent two-host studio, multi-camera coverage, performance direction, character/set continuity and sophisticated generated conversational sequences once those capabilities meet Unraveled's quality standard.

### Later

Premium stock marketplaces, sophisticated automated licensing procurement, fully automated production assembly, and multiple output formats.

This sequence is advisory — it does not weaken the target-state vision described elsewhere in this document, it separates *what Unraveled eventually should do* from *what must exist to prove the concept*.

The implementation system should determine the appropriate milestones and dependencies.

---

# Production Roles Are Responsibilities, Not Required Agents

The 19 Production roles listed elsewhere in this specification (§23) describe capabilities that the system should possess — they are not a requirement for 19 persistent agents.

The orchestration system may determine that, for example, five agents plus a set of deterministic tools cover all 19 responsibilities. That distinction is what keeps this design from ballooning unnecessarily.

They are not a requirement that every responsibility become a dedicated long-running AI agent.

The implementation system may determine that responsibilities are best implemented as:

* dedicated agents
* shared agents with multiple modes
* deterministic services
* tools
* validation jobs
* model calls
* human workflow
* combinations of the above

Favor the simplest structure that preserves the required institutional responsibilities and quality standards.

---

# Cost Governance

Documentary Production introduces meaningful variable costs.

The system should therefore treat production economics as a first-class operational concern.

Where reasonably possible, Unraveled should understand or estimate costs related to:

* supplemental research
* media discovery
* visual analysis
* transcription
* image generation
* video generation
* host generation
* text-to-speech
* music generation/licensing
* sound effects
* premium stock
* archival licensing
* rendering
* storage
* editing/export services

A production project should eventually be capable of reporting:

* estimated production cost
* actual production cost
* cost by production category
* cost by scene
* cost by generated asset
* premium licensing costs
* total cost per finished minute

Cost awareness should help Production choose intelligently between alternatives without allowing cost optimization to compromise evidence quality.

Provider-specific pricing should remain implementation/configuration data rather than being embedded permanently into Product Design.

---

# Rights Publication Gate

Automated rights analysis should dramatically reduce manual licensing work, but it should not independently authorize publication.

Production should distinguish between:

**Automated Rights Assessment**

and

**Publication Clearance**

Assets with ambiguous or restrictive rights should remain clearly flagged.

Commercial publication should include an explicit human rights-clearance checkpoint until the organization determines that another level of automation is legally appropriate.

Media provenance and evidence of license conditions should be retained wherever practical.

For commercial YouTube publication, the two states should remain visibly distinct, e.g.:

```
RIGHTS AUTOMATED REVIEW: PASS
HUMAN RIGHTS CLEARANCE: APPROVED
```

Anything ambiguous stays out of the published render until the second line is explicitly set.

---

# Media Vision — Human-Assisted First

The ability to inspect and understand media is considered a high-value Production capability and a technical risk worth validating early.

The initial objective does not need to be autonomous final editing.

The system should first become highly effective at:

* understanding candidate media
* identifying useful ranges
* summarizing visual content
* finding relevant moments
* ranking candidate shots
* identifying evidence/context
* rejecting misleading footage
* presenting recommendations to an editor

Human confirmation of proposed clip ranges is acceptable and expected during early stages.

Increasing autonomy should occur only when demonstrated reliability justifies it.

Its job in early stages is to **suggest and rank**, not to autonomously make the final selection, e.g.:

```
02:13–02:25 — 94/100 — excellent exterior establishing shot
05:48–06:04 — 91/100 — original equipment demonstrated
08:21–08:32 — 76/100 — useful but partially obscured
10:14–10:39 — reject — unrelated to current claim
```

A human should be able to confirm the top candidate in seconds rather than review raw footage from scratch.

---

# Virtual Host Dependency

Persistent virtual hosts and a high-end multi-camera studio remain an important part of the desired Unraveled show identity.

They should not be a dependency for proving Documentary Production.

Unraveled should be capable of producing an excellent evidence-driven documentary using:

* narration
* archival evidence
* documents
* photography
* graphics
* maps
* timelines
* reconstruction
* music
* sound design

before requiring solved virtual-human continuity.

The host system should be added when it improves the program rather than used to compensate for weak storytelling.

---

# Platform Compliance

Documentary Production must treat destination-platform rules as production requirements.

For YouTube, the system should maintain current awareness of requirements affecting:

* AI/synthetic-media disclosure
* altered-real-event imagery
* generated hosts
* generated music
* impersonation
* reused media
* copyright
* commercial licensing
* monetization eligibility
* repetitive or mass-produced content
* thumbnails and metadata

The production workflow should preserve sufficient metadata to determine when disclosure is required.

Where a generated or altered element materially affects the viewer's understanding of reality, the system should favor transparency. As of this writing, YouTube's own disclosure guidance specifically calls out realistic AI-generated or meaningfully altered footage depicting events that did not actually happen, and separately calls out AI-generated music — both directly relevant to documentary production.

YouTube's monetization policy separately treats generic, repetitive, mass-produced AI content as "inauthentic content." A recurring format, recurring hosts, and a recurring visual/sonic identity are fine; what is not fine is episodes that are substantively interchangeable. Each episode must carry materially different substance, evidence and original commentary — which is a natural strength of an investigation-driven system like Unraveled, but must be a deliberate design constraint rather than an assumed side effect.

Platform compliance requirements will change over time and should therefore be treated as maintainable policy rather than static assumptions embedded permanently in the architecture.

---

# Originality and Anti-Content-Farm Principle

Automation should never turn Unraveled into a volume-driven template content operation.

Recurring:

* hosts
* studio
* graphics
* music motifs
* titles
* episode structure

are part of a show's identity.

Recurring **substance** is not.

Each documentary should derive its narrative, evidence, visual language and conclusions from the unique underlying investigation.

The production system should actively favor original research value, commentary and storytelling over production volume.

The objective is not:

> Make more videos with fewer people.

The objective is:

> Allow Unraveled's unusually deep research to be expressed visually at a level of quality that would otherwise require a substantially larger documentary production staff.
