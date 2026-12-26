//! Language packs for the on-device translation of descriptions: fetched on request, checked, kept in the data folder.

use sha2::{Digest, Sha256};
use std::future::Future;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use std::time::Duration;
use tokio::sync::watch;

use crate::sync::{LockExt, RwLockExt};

/// One file of a pack; its sizes and its hash are compiled in, so a server can fail to send it but never choose it.
pub struct PackFile {
    pub kind: &'static str,
    pub name: &'static str,
    pub size: u64,
    /// How large it is on the way, as gzip.
    pub packed: u64,
    pub sha256: &'static str,
}

pub struct Pack {
    pub lang: &'static str,
    /// The folder a fetch fills, and the one a removed pack is deleted from.
    part: &'static str,
    old: &'static str,
    /// Where in Mozilla's store its files are; each model has a folder of its own, so another one is another address.
    folder: &'static str,
    /// Three, or four where English and the language have a vocabulary each.
    pub files: &'static [PackFile],
}

/// A pack from its language, its folder and each file's kind, name, size, packed size and SHA-256.
macro_rules! pack {
    ($lang:literal, $folder:literal, [$(($kind:literal, $name:literal, $size:literal, $packed:literal, $sha256:literal)),+ $(,)?]) => {
        Pack {
            lang: $lang,
            part: concat!($lang, ".part"),
            old: concat!($lang, ".old"),
            folder: $folder,
            files: &[$(PackFile { kind: $kind, name: $name, size: $size, packed: $packed, sha256: $sha256 }),+],
        }
    };
}

/// Mozilla's Firefox Translations models, English to the language named (MPL-2.0), as packs.json lists them.
const PACKS: &[Pack] = &[
    pack!("bg", "models/en-bg/retrain_hr_eAF9fkYRScmBmvvfdT4XWw/exported", [
        ("model", "model.enbg.intgemm.alphas.bin", 31_561_787, 23_432_015, "e2b30db98ac6706efc893067a74e51f36f015a8f820fe8a4f0f5052fa6a22f30"),
        ("lex", "lex.50.50.enbg.s2t.bin", 3_075_948, 1_548_577, "93d4ca4412db269cc4164cbfa04c08edd0f65690c8264d6215a0522d4a13ec1a"),
        ("vocab", "vocab.enbg.spm", 922_482, 434_940, "4bafad5fcc0e771ed82233d1e99d69dcb96487b430702f7e688615c8a61f3df4"),
    ]),
    pack!("cs", "models/en-cs/retrain_hr_F_JF0vqvSjSwn3caQQcicA/exported", [
        ("model", "model.encs.intgemm.alphas.bin", 31_561_787, 23_192_301, "1d7855f91c3e2b8ef79fbea62707d46ceb8a1ad01834ef6dd500f32a7006cc2c"),
        ("lex", "lex.50.50.encs.s2t.bin", 3_572_436, 1_896_925, "699b9b59fe3acbcddf831380024b2e139f2cbe225dce96d59ade2b159318f58b"),
        ("vocab", "vocab.encs.spm", 815_154, 412_691, "ee4b8ce15c8e1237c5f7a2d04741341beb0a5d5c09820f7ec08f13ee2b212755"),
    ]),
    pack!("da", "models/en-da/spring-2024_XUm0Ij8WSfabkKeKA_Xv_g/exported", [
        ("model", "model.enda.intgemm.alphas.bin", 17_141_051, 12_723_889, "0157ed1162dd5a7a0fc6a3cc86014ec21cb47a8febf77164df24d8921270bb29"),
        ("lex", "lex.50.50.enda.s2t.bin", 3_864_788, 1_582_768, "d183786cae59a5df06d5b00c58e3ec2a5791d302240a65540fc6a1da2b66eada"),
        ("vocab", "vocab.enda.spm", 795_349, 398_818, "b06349522bf053e4a6f01efc4d1450e4fe35717a938a82831988c087229c9619"),
    ]),
    pack!("de", "models/en-de/retrain_hr_fix_names_SCgGhxUPQ2WAECHLRtzrMg/exported", [
        ("model", "model.ende.intgemm.alphas.bin", 31_561_787, 22_992_073, "8df29d9494d19f47fd5d97c6a73474c6f657e9f81c1a607c431d02befdf3810f"),
        ("lex", "lex.50.50.ende.s2t.bin", 4_347_672, 2_314_750, "7ed39f1cffbd68a27ddf05bbfe068de2060f1d7e69f1a20e27ae923551dd7393"),
        ("vocab", "vocab.ende.spm", 810_073, 413_879, "69f730becafa48e3bb2c244eab66456877c08959a02f2bd5519b5a3088b62f9c"),
    ]),
    pack!("el", "models/en-el/spring-2024_Y3ThG3XkTxG4ROUQK2LpVg/exported", [
        ("model", "model.enel.intgemm.alphas.bin", 17_141_051, 12_808_027, "724b358d399c6b23444de36d76e9e2630c7024c29d9e617323b820a11631535a"),
        ("lex", "lex.50.50.enel.s2t.bin", 2_856_724, 1_352_643, "c2acd9241eb8a1e5b13a43efa5723628839d6e3b3dc7b93e2f20990a6ab81e24"),
        ("vocab", "vocab.enel.spm", 896_168, 419_275, "0ffc5569d7f400f03539c5fc3e28ff35f1d0381eba0ec866c44aef0c26f3ce5e"),
    ]),
    pack!("es", "models/en-es/retrain_hr_fix_names_CUAEXUHoQum_cFqh-ZAryw/exported", [
        ("model", "model.enes.intgemm.alphas.bin", 31_561_787, 22_698_792, "3b1c399511c01c84c36fae5c0524df44096288efdc8236e182b5c97d7ad2244c"),
        ("lex", "lex.50.50.enes.s2t.bin", 4_198_436, 2_265_250, "7d51237c0a07027dcd61643cfbbb0f8c48597d19907ef53d2cae9d6bec2cf25c"),
        ("vocab", "vocab.enes.spm", 816_054, 409_312, "5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad"),
    ]),
    pack!("et", "models/en-et/retrain_hr_GubU3EaMRY2VkR8p1dPUNw/exported", [
        ("model", "model.enet.intgemm.alphas.bin", 31_561_787, 22_951_751, "36bdc87f8d500861a5d286ebd3ea58df530da87e31b8a233f5e9c46c300c281d"),
        ("lex", "lex.50.50.enet.s2t.bin", 3_488_368, 1_865_410, "259c60582f49449c226a6e5a369481c68322013f367e459e54c595686c05d4d8"),
        ("vocab", "vocab.enet.spm", 817_574, 414_262, "89a3deea4ae7d674fb46a4dae39135dd4dfaac9786f2868d0b5bc5c0aca2ef83"),
    ]),
    pack!("fi", "models/en-fi/retrain_hr_b45LsGaNQFyDRhHAvBbKrA/exported", [
        ("model", "model.enfi.intgemm.alphas.bin", 31_561_787, 22_580_027, "88b0caa4cc6980d632801cb2b1950748f1dc43ad2ac83678917ad86c720b5cdd"),
        ("lex", "lex.50.50.enfi.s2t.bin", 3_490_092, 1_875_557, "26e95a87f87e4b0fa9a35524cf9fea691204504453877ba4ac81ccc66af1488c"),
        ("vocab", "vocab.enfi.spm", 818_770, 414_280, "6a866911427f2916609ae89c7f2f04a78de3fdd8aa183039ecba986635d4f246"),
    ]),
    pack!("fil", "models/en-tl/next26-nllb-bc09_DGa0cH2-QKOhfrPkVbnJFQ/exported", [
        ("model", "model.entl.intgemm.alphas.bin", 31_561_787, 23_500_661, "33b71965ab9c9c533c63444551c9483e811dd540e75e4cfe21d062a83a60b72f"),
        ("lex", "lex.50.50.entl.s2t.bin", 2_782_328, 1_412_886, "6e129305669e4b79ac6fed8f9f4bea3b7f1372440bc26670d94b40a4f3398164"),
        ("vocab", "vocab.entl.spm", 812_108, 408_817, "bc9fe1743f2ef0b91c71506c47b0344ef9d3ce6047becfbced81c6c6dbb6109b"),
    ]),
    pack!("fr", "models/en-fr/retrain_hr_NLIxDbE1TBGyOTI-zwZagw/exported", [
        ("model", "model.enfr.intgemm.alphas.bin", 31_561_787, 23_045_432, "6322e296d4fecfe395a8d5723da4ec37ecbe6d7613bb1dfcf4b28e2a47498b68"),
        ("lex", "lex.50.50.enfr.s2t.bin", 4_372_936, 2_297_334, "2585ed98d3af0bc949865aedeb390493d591f56870814376e73e4144c41ed059"),
        ("vocab", "vocab.enfr.spm", 814_404, 409_706, "783abf3abe075afdf8d85d233994bef2c3a064e935ab1bed946820aff6ac002a"),
    ]),
    pack!("hi", "models/en-hi/h1-2025_KoJuCNf_Q42R2Bz6j2jlOQ/exported", [
        ("model", "model.enhi.intgemm.alphas.bin", 17_141_051, 12_736_263, "18682fa6aa1c1b2f78a6fcbcb354755094d623e65436ef7821720c5213e11a49"),
        ("lex", "lex.50.50.enhi.s2t.bin", 3_504_820, 1_690_062, "b473f6fe41cdb7c1dbeeb714fc50314feab77b0af2b2da6f7830ee14492dd847"),
        ("vocab", "vocab.enhi.spm", 925_360, 430_026, "8017cbf812bae400794c424699b89de90db06ac7a4ca67a420013a9f68b270c1"),
    ]),
    pack!("hr", "models/en-hr/hbs-topk10_PLHJ-5OxSNyWlwZM12Kghw/exported", [
        ("model", "model.enhr.intgemm.alphas.bin", 31_561_787, 22_758_240, "2f34590dff70aec009d3c6e9bee7a4a18aa6a0a1978c7dc49c686eb454b77704"),
        ("lex", "lex.50.50.enhr.s2t.bin", 3_232_644, 1_713_561, "70cf1afc8aeb6d7ed7dc269ccdd4e40e2d139a2b1106313c94210d32b14bc845"),
        ("vocab", "vocab.enhr.spm", 820_766, 410_897, "6b86a23aac0ba7aae69218826600afe1c70b3e5830814d9428f7248d23e016f8"),
    ]),
    pack!("hu", "models/en-hu/next26_Tzv045N-SASkA8X287pEqg/exported", [
        ("model", "model.enhu.intgemm.alphas.bin", 31_561_787, 22_889_950, "0c42f56edca74b3f732a74c64553c47d0005b50cf095f43024601985fab5d461"),
        ("lex", "lex.50.50.enhu.s2t.bin", 3_419_024, 1_794_658, "b1c9763567bfa24082fee43a9c4cc05b8ceada949fa52f6686b11f70ce481238"),
        ("vocab", "vocab.enhu.spm", 832_855, 421_527, "8c3038afc15c5a3f7bb3c6fc4c4962907632b6f6d0ce7444974504bef19ef57b"),
    ]),
    pack!("id", "models/en-id/spring-2024_bbjDBFoDTNGSUo2if3ET_A/exported", [
        ("model", "model.enid.intgemm.alphas.bin", 17_141_051, 12_503_257, "f81f13eef703a4e0650ffc3138a0f4bab7b6c8bfd173ef1b7bda68d16b8bc7e8"),
        ("lex", "lex.50.50.enid.s2t.bin", 3_515_428, 1_734_565, "d37f72bcab6e7bc52fd223350f95521b5810bb2486a97275f86077988fced3f4"),
        ("vocab", "vocab.enid.spm", 773_211, 379_806, "61bc7db24d3b6de638a02a280580a273fe0c942ecbe8a8204b2f81978211db22"),
    ]),
    pack!("it", "models/en-it/retrain_hr_fix_names_GPSr_u8PSmC9fOx1ZDCHoA/exported", [
        ("model", "model.enit.intgemm.alphas.bin", 31_561_787, 23_892_889, "248f47568788ecc351da7e5e07064d4153b4f71e011364ae2c931ffeec4d1cc2"),
        ("lex", "lex.50.50.enit.s2t.bin", 4_133_192, 2_209_348, "8b21914804625b2777dae7fdb636eb78f02a3eb8b7bceaa50f29ac740961da93"),
        ("vocab", "vocab.enit.spm", 812_724, 407_598, "3ef0211d4ae6db21440892f180f2019fe2bfc110a330ffa9d2eca9665e4f2bc5"),
    ]),
    pack!("ja", "models/en-ja/llmaat_finetune10M_qe8_f2_ApiGGQIwTKuF9i_k3n9Q2Q/exported", [
        ("model", "model.enja.intgemm.alphas.bin", 43_849_787, 33_052_218, "59ae659f9bb63e4f81f474fe3c03d3f4499434b5f9e779fab7c12a45f31fd562"),
        ("lex", "lex.50.50.enja.s2t.bin", 4_128_360, 2_341_409, "edfb7eb47b98a2689b804ab3614c31b24f1257aa54b1154da3d85e1ae8152d9f"),
        ("vocab", "srcvocab.enja.spm", 796_275, 404_352, "970c98d174fc01e0339fbabbf45af36a4be3f26f819ec1a5ea1189f71e091889"),
        ("target-vocab", "trgvocab.enja.spm", 827_144, 431_278, "3b3d9f8f3a034d98d0a476f1794fa79c01e4e98a967ceb6777a66ba2d03ec1e1"),
    ]),
    pack!("ko", "models/en-ko/cjk_retrain_base-memory_GP50C3MpQ9apCWZOW-f3PA/exported", [
        ("model", "model.enko.intgemm.alphas.bin", 43_849_787, 33_738_001, "ffe5ef2ce3f2e944055e35310bab186f6a70d533a0ee4394adf716a0e383afbb"),
        ("lex", "lex.50.50.enko.s2t.bin", 6_449_612, 3_471_311, "96efba97d4bb93ab362e5569bea0f115184d2f68d63b67305ee663c18e32fbeb"),
        ("vocab", "srcvocab.enko.spm", 791_280, 402_480, "8d4e3141868efd410eb86c2b60d41aa6bc6b46e4c4b2c0b85e3792493c69d802"),
        ("target-vocab", "trgvocab.enko.spm", 815_353, 412_614, "2ece21b28dd7022d36127d17423a74dabf544787dfc1cf614f7b565f93a4a1d3"),
    ]),
    pack!("lt", "models/en-lt/h1-2025_CpawQ31iTrmnax9Xi0DkBw/exported", [
        ("model", "model.enlt.intgemm.alphas.bin", 31_561_787, 22_865_642, "d27c676d9d761c2abfffec83956e32b2923f3f745b56acdbd84c49d888cdc94e"),
        ("lex", "lex.50.50.enlt.s2t.bin", 3_421_640, 1_769_752, "5972c834218c7beea241dc8fe77c2e577a8d8b4eb3d3dc286d10ad890c64d374"),
        ("vocab", "vocab.enlt.spm", 806_827, 403_356, "5d38fe70ff4a50368af756b715b69519c9ee064c27cbceeabc90d4e1a10f25a8"),
    ]),
    pack!("lv", "models/en-lv/h1-2025_L9sajlF2TCKfEzDro4tK3Q/exported", [
        ("model", "model.enlv.intgemm.alphas.bin", 31_561_787, 23_727_668, "715f9f444dffa0b39e71955c28bffd30afa4cc8300a192ec8fabb766cc5ba11d"),
        ("lex", "lex.50.50.enlv.s2t.bin", 3_359_096, 1_725_879, "d54b9bc278558444c5c25df5ae7339b73eee55cf79705f19fec672b6d55d959c"),
        ("vocab", "vocab.enlv.spm", 816_287, 407_540, "63146b49ce46ba1283b6956e38efdd4899d1a409cad9d2b6a06cbd4e32ca0808"),
    ]),
    pack!("ms", "models/en-ms/h1-2025_Ba76abX1Qtums6Vbv95tzg/exported", [
        ("model", "model.enms.intgemm.alphas.bin", 17_141_051, 13_039_668, "3d6961462ffa711413d513624d7e6399b3560c2b0994daa73b0a45699e657af8"),
        ("lex", "lex.50.50.enms.s2t.bin", 3_936_428, 2_044_118, "be8fec4866c9ed2cf669adaea2e259c4c22f34838032eb0ee117c10fcb968c4c"),
        ("vocab", "vocab.enms.spm", 802_440, 404_033, "c1f182330fb8c80778da36dd6e5bde59464db2390f623ea62817081cc759695a"),
    ]),
    pack!("nb", "models/en-nb/h1-2025_A0d8NsivR6Szy2dI4Nz6FQ/exported", [
        ("model", "model.ennb.intgemm.alphas.bin", 17_141_051, 12_713_727, "78429eb7f544361061c9d9ec2f0872adf30b76e4c9ef3dbaab1210a0f2aa19b5"),
        ("lex", "lex.50.50.ennb.s2t.bin", 4_234_572, 2_193_397, "0780a1659ef460864ba92da6d58ca6f9056fb8ec8be507c189aeb25ce23e429f"),
        ("vocab", "vocab.ennb.spm", 802_190, 409_037, "cad75f2c3eccb9545b571ca32f235e6ffaae6d8a77bfa808cf8068948c421f10"),
    ]),
    pack!("nl", "models/en-nl/retrain_hr_fix_names_fR8XhBiBQniIbi4I_ebJ2Q/exported", [
        ("model", "model.ennl.intgemm.alphas.bin", 31_561_787, 23_386_633, "7e8402da61972dc2fdcf7147c7f1e12f7916a6d9349514ee7a731288357575a9"),
        ("lex", "lex.50.50.ennl.s2t.bin", 4_030_624, 2_155_034, "bb4922718f8ca6d746ad090c0a88110a664dc050ee3f311bce33698b4e1679e9"),
        ("vocab", "vocab.ennl.spm", 807_708, 410_222, "c09588ca5662b230ed65bd39a07f58d9f7dd21c3a19e4aeb1bff39bf3b297c56"),
    ]),
    pack!("pl", "models/en-pl/retrain_hr_fix_names_YmTlfuUsSKCbUp75UXaUuw/exported", [
        ("model", "model.enpl.intgemm.alphas.bin", 31_561_787, 22_577_447, "b0b59716bcc8f46b8dc6ab5c32a2732acaad42a5a6d9ae9b472526a1bb0d71d4"),
        ("lex", "lex.50.50.enpl.s2t.bin", 3_540_052, 1_874_327, "d7d7b364673f633763c9f8f2e8ee9c7a184e92f4086e8b84abe870a2a8dbe5d5"),
        ("vocab", "vocab.enpl.spm", 821_612, 413_194, "2000f182efa8ce5f69bc3f9e574666b5bc2c0af684eedd32f69d15aa9021ea85"),
    ]),
    pack!("pt", "models/en-pt/retrain_hr_fix_names_Vnb0RUXTTd67hR-oLHM3eg/exported", [
        ("model", "model.enpt.intgemm.alphas.bin", 31_561_787, 23_340_019, "07892fd2544ee79dcb643615d8f2debb9793fae16842e87c328e27a3dd26a770"),
        ("lex", "lex.50.50.enpt.s2t.bin", 3_970_340, 2_117_608, "ccb4c31c9e1899d77a200e71a86958e6ef6c8649627d0bbf3f873b57d9f236bd"),
        ("vocab", "vocab.enpt.spm", 816_726, 408_686, "d9f46182823d5bbc84201252b2dfcac28f63e561f0ec827ed858f241864c9def"),
    ]),
    pack!("ro", "models/en-ro/spring-2024_Ov3G4D_DRJa-4qTlILkPhg/exported", [
        ("model", "model.enro.intgemm.alphas.bin", 17_141_051, 12_207_487, "aa98c415e5beb1c5ee2f7d2508a3bbba949be223d7d9e5e1788ad0ae8598dda5"),
        ("lex", "lex.50.50.enro.s2t.bin", 3_739_880, 1_846_074, "508bce64a8bc906a99043ad2f4855b4662e06f8827c1c6a75ab83181b4f17f81"),
        ("vocab", "vocab.enro.spm", 801_522, 397_137, "d89eedf6cbbcb30d7ed4b0b092189196ac2b010ec0c3ede33a6676b17ea1c95e"),
    ]),
    pack!("ru", "models/en-ru/retrain_base-memory_KJ23-iDVTcymG1ZldWY17w/exported", [
        ("model", "model.enru.intgemm.alphas.bin", 31_561_787, 21_988_864, "184cb5cda528eeefc0f75f5d0035d787b71d74af135e3c5608d01ae02ecfb920"),
        ("lex", "lex.50.50.enru.s2t.bin", 2_774_540, 1_378_563, "4d91839726b960e70b6d05c53d0cffd16262832b1c0e1ea99d66f412dcc6a239"),
        ("vocab", "vocab.enru.spm", 904_455, 419_005, "56ee63e14e8cb926c394242adc3ed7cc602644c3d33058cff2ce2959d52a6258"),
    ]),
    pack!("sk", "models/en-sk/h1-2025_NbGVkenLTPiss8w800509A/exported", [
        ("model", "model.ensk.intgemm.alphas.bin", 31_561_787, 22_902_983, "e33af359fd58c8958104b1b74b3ea302800ccba2f125c1629e09d7f9dd9a3804"),
        ("lex", "lex.50.50.ensk.s2t.bin", 3_356_348, 1_708_788, "f3d1aec4ee5246d6a6ee5dc7ed4c6b18f6071c7baca69bf1344aef675b95515d"),
        ("vocab", "vocab.ensk.spm", 808_888, 405_652, "cfa6a9e601d74686b117f041eb1ad9de94c34219110b67367d570a9e27026a46"),
    ]),
    pack!("sl", "models/en-sl/h1-2025_Ph0DK4RhRMe7z4cLk-f7eg/exported", [
        ("model", "model.ensl.intgemm.alphas.bin", 31_561_787, 22_669_559, "a34fc5cc2f52733f64e37f8512cf1ddc4723c08a7a1a59d01fc2b6e641fc2280"),
        ("lex", "lex.50.50.ensl.s2t.bin", 3_428_300, 1_741_316, "2190798297bc12505f917189defcf451ab5bd2e815bc05df244dc291dc2ae63b"),
        ("vocab", "vocab.ensl.spm", 803_212, 398_763, "7cd295383c46824c05a05db76b543d3595f2516537dd22b77190a45c8919224d"),
    ]),
    pack!("sr", "models/en-sr/hbs-topk10_KZK68xhrQWWeK6xcMRtd9A/exported", [
        ("model", "model.ensr.intgemm.alphas.bin", 31_561_787, 23_014_587, "d26e1c5a01f917c38ccda17d1bf116024ac4d988105e1bbf70bc5e8f9191c57a"),
        ("lex", "lex.50.50.ensr.s2t.bin", 2_542_096, 1_289_317, "b2ae22b4d7bc4295d25b8a55559ebbdbd8f728bc8de5c3d6f110bd44ce7d8962"),
        ("vocab", "vocab.ensr.spm", 922_599, 433_623, "7f54ba1554b7b1a89299a0ec5950535432f062b50a5f8c9bcd664a2444fa882a"),
    ]),
    pack!("sv", "models/en-sv/spring-2024_bQQme71PS4eZRDl3NM-kgA/exported", [
        ("model", "model.ensv.intgemm.alphas.bin", 17_141_051, 12_775_086, "65ea0db8e658435846f297384face62dbf1804cfc92de8388b0e368e6ecc25a7"),
        ("lex", "lex.50.50.ensv.s2t.bin", 3_948_180, 1_921_270, "5761c39887a0e0cd3dd38d22cadc31cecd2a43b0514c4bba96b426736e7fd72d"),
        ("vocab", "vocab.ensv.spm", 793_868, 398_384, "ff7e366ff4228107e58d76ca348e7dea2eb325452363d68e0047e97fb483e40e"),
    ]),
    pack!("th", "models/en-th/new-opuscleaner-en-th-onestage-topk10_WIvJuHhrSyiXLtJBJOUrsA/exported", [
        ("model", "model.enth.intgemm.alphas.bin", 31_561_787, 22_976_729, "80e326097655fca75f841130da3338a849aa245374e1616448bcf37b9523a05a"),
        ("lex", "lex.50.50.enth.s2t.bin", 3_016_612, 1_601_933, "6961ce07f38e6c113a70855706aa7cad4cc828f986d1751c33f14699f885a2e8"),
        ("vocab", "vocab.enth.spm", 993_517, 450_379, "5deff7093d558768f8c22406449202e27595f023cc383a2b66beed240ed46443"),
    ]),
    pack!("tr", "models/en-tr/spring-2024_LiFGeNrEQpKdNlziG2qP_A/exported", [
        ("model", "model.entr.intgemm.alphas.bin", 17_141_051, 13_159_314, "ea3cd4ee09de190df265c78d84260e277a9a8a3ddff05eb55d72afe7fc0fdbf4"),
        ("lex", "lex.50.50.entr.s2t.bin", 3_261_300, 1_546_258, "3aba0be842bd4c192659c781e6fdce8eb9b2b1fff29a40d22f75da369d59f46f"),
        ("vocab", "vocab.entr.spm", 798_793, 395_473, "a220363d60391f7ce3df8ec9785424dbc00c24d5786d1a4308cf8ca3ed3385c2"),
    ]),
    pack!("uk", "models/en-uk/docmt-vocab_a2OVwdI-Sg-SBZ_0Joqb0w/exported", [
        ("model", "model.enuk.intgemm.alphas.bin", 31_561_787, 22_864_374, "ed8bb4a811e1c45a259e91052080d25e5c8b4e2df0e59cb1521c04a57855ef97"),
        ("lex", "lex.50.50.enuk.s2t.bin", 3_054_364, 1_564_122, "dbfd4f8dc95da9c575164f7fc95ef00a2fb5f7d9f51b656559f99eeebdb57c87"),
        ("vocab", "vocab.enuk.spm", 922_077, 436_850, "4dd6a91feff71e745395dcc0d52f885848ca0d843d5f70628ca51b3be1b70b45"),
    ]),
    pack!("vi", "models/en-vi/test_prompsit_Ep8JhBQ3QRizDT91JVy8KQ/exported", [
        ("model", "model.envi.intgemm.alphas.bin", 31_561_787, 24_244_705, "04fa6044593a404c2aa02b3096f203880852df6f8f41e5eb966ed9f2b4366737"),
        ("lex", "lex.50.50.envi.s2t.bin", 4_597_684, 2_246_027, "18116817fcd3d24dcdfd97cb57e9e60472800dae3b8a007f6f36d61d645f699c"),
        ("vocab", "vocab.envi.spm", 785_200, 400_183, "76daa9a49e393e50c865c889290e4dc36e9453e5e1ec9df7b9f3bc39ea782537"),
    ]),
    pack!("zh-Hans", "models/en-zh/llmaat_finetune10M_qe8_f2_ByQcSxGXQRqGi-UTxYE43g/exported", [
        ("model", "model.enzh.intgemm.alphas.bin", 43_849_787, 33_375_922, "4e5accc141373565ddc8fa1565bceaa8d0c3482a82cab8131c719ebcc6c2157c"),
        ("lex", "lex.50.50.enzh.s2t.bin", 4_485_184, 2_536_039, "8575d8daa10e2dbff316dcdf8e1ce475357bcc2c92bdc63b736a2d5add22f681"),
        ("vocab", "srcvocab.enzh.spm", 806_952, 407_784, "bd9b65504acc6d9726dd281f7defc2adb7c2c22d0688fe2f84697de25197c8c5"),
        ("target-vocab", "trgvocab.enzh.spm", 772_004, 425_748, "aded6993c36e440284d11cec3f6b8aef9c0e43188a772d80be342a713adf223d"),
    ]),
    pack!("zh-Hant", "models/en-zh_hant/zh_hant_llmaat_finetune10M_qe8_f2_aQ8azdOMQOSBVjBDOVDIZQ/exported", [
        ("model", "model.enzh_hant.intgemm.alphas.bin", 43_849_787, 33_291_007, "559ab90d723a58c1f1e2ab7cc12137bc667af5ba3e325e3eb30b5cdc930db520"),
        ("lex", "lex.50.50.enzh_hant.s2t.bin", 4_057_188, 2_290_215, "d891404d1436a7334df12539fe30a26f9e9f2b80bd42fdb8b5f8849e8a1e942b"),
        ("vocab", "srcvocab.enzh_hant.spm", 803_694, 404_976, "2266df70492162a249ab1c0154f929bd6098b246544c666c1a0d5a24dde7d2ea"),
        ("target-vocab", "trgvocab.enzh_hant.spm", 751_671, 416_659, "22b91a4436d70b91ab8777c677252ab5fae2bc284d71f977df5206c110e3444c"),
    ]),
];

/// How long a server may send nothing before the fetch gives up.
const STALL: Duration = Duration::from_secs(15);

/// Held while a pack's file is read, and by a removal, which waits for it: Windows moves no folder with an open file.
static READING: RwLock<()> = RwLock::new(());

/// How often a refused move is tried; Windows refuses one while any program, such as a scanner, has a file in it open.
const MOVE_TRIES: u32 = if cfg!(windows) { 20 } else { 1 };
const MOVE_PAUSE: Duration = Duration::from_millis(100);

type Outcome = Result<(), String>;

struct Running {
    lang: &'static str,
    received: u64,
    ended: watch::Receiver<Option<Outcome>>,
}

/// The one fetch that may run at a time, so a page opened meanwhile can show it and wait for it.
pub struct Fetches(Mutex<Option<Running>>);

/// Stands for the running fetch; dropping it makes room for the next one.
pub struct Fetching<'a> {
    fetches: &'a Fetches,
    ended: watch::Sender<Option<Outcome>>,
}

impl Fetches {
    pub const fn new() -> Self {
        Self(Mutex::new(None))
    }

    pub fn begin(&self, lang: &'static str) -> Result<Fetching<'_>, String> {
        let mut running = self.0.guard();
        if running.is_some() {
            return Err("busy: a pack is already being fetched".into());
        }
        let (sender, ended) = watch::channel(None);
        *running = Some(Running { lang, received: 0, ended });
        Ok(Fetching { fetches: self, ended: sender })
    }

    /// Runs `act` with the language being fetched; no fetch starts meanwhile, so `act` may clear folders.
    pub fn hold<T>(&self, act: impl FnOnce(Option<&str>) -> T) -> T {
        act(self.0.guard().as_ref().map(|r| r.lang))
    }

    /// How many bytes of this language have arrived, or none where it is not being fetched.
    pub fn received(&self, lang: &str) -> Option<u64> {
        self.0.guard().as_ref().filter(|r| r.lang == lang).map(|r| r.received)
    }

    /// Waits for the running fetch of this language and answers its result, or none where there is no such fetch.
    pub async fn follow(&self, lang: &str) -> Option<Outcome> {
        let mut ended = self.0.guard().as_ref().filter(|r| r.lang == lang)?.ended.clone();
        let outcome = ended.wait_for(Option::is_some).await.ok().and_then(|o| o.clone());
        Some(outcome.unwrap_or_else(|| Err("other: the fetch ended without a result".into())))
    }
}

impl Fetching<'_> {
    pub fn received(&self, bytes: u64) {
        if let Some(running) = self.fetches.0.guard().as_mut() {
            running.received = bytes;
        }
    }

    /// Tells whoever follows this fetch what it came to.
    pub fn end(self, outcome: &Outcome) {
        self.ended.send_replace(Some(outcome.clone()));
    }
}

impl Drop for Fetching<'_> {
    fn drop(&mut self) {
        *self.fetches.0.guard() = None;
    }
}

pub fn pack(lang: &str) -> Option<&'static Pack> {
    PACKS.iter().find(|p| p.lang == lang)
}

impl Pack {
    /// What it takes on the device.
    pub fn size(&self) -> u64 {
        self.files.iter().map(|f| f.size).sum()
    }

    /// What comes over the line.
    pub fn download(&self) -> u64 {
        self.files.iter().map(|f| f.packed).sum()
    }
}

/// The store that mozilla/firefox-translations-models names for its models, not the service Firefox itself updates from.
const STORE: &str = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data";

/// Where the packs come from; only a test build names another server, and only while it is compiled.
pub const fn base_url() -> &'static str {
    match option_env!("KARASU_PACK_BASE") {
        Some(url) => url,
        None => STORE,
    }
}

/// Android leaves this folder out of its backup, which is refused whole once an app brings more than 25 MB.
pub const FOLDER: &str = "translation";

fn address(base: &str, pack: &Pack, file: &PackFile) -> String {
    format!("{base}/{}/{}.gz", pack.folder, file.name)
}

fn root(data: &Path) -> PathBuf {
    data.join(FOLDER)
}

pub fn dir(data: &Path, pack: &Pack) -> PathBuf {
    root(data).join(pack.lang)
}

fn part_dir(data: &Path, pack: &Pack) -> PathBuf {
    root(data).join(pack.part)
}

/// Where a pack waits to be deleted, so a removal that halts never leaves a broken one in its place.
fn old_dir(data: &Path, pack: &Pack) -> PathBuf {
    root(data).join(pack.old)
}

/// Whether every file is there at its full size; the folder only gets its name after the hashes matched.
pub fn installed(data: &Path, pack: &Pack) -> bool {
    let dir = dir(data, pack);
    pack.files.iter().all(|f| std::fs::metadata(dir.join(f.name)).is_ok_and(|m| m.len() == f.size))
}

/// Every pack this device holds whole, for the settings that remove one.
pub fn on_disk(data: &Path) -> Vec<&'static Pack> {
    PACKS.iter().filter(|p| installed(data, p)).collect()
}

/// Clears what a closed fetch or a halted removal left; `fetching` names the pack whose folder a fetch still fills.
pub fn sweep(data: &Path, fetching: Option<&str>) {
    PACKS.iter().for_each(|pack| sweep_pack(data, pack, fetching));
}

fn sweep_pack(data: &Path, pack: &Pack, fetching: Option<&str>) {
    clear_leftover(data, pack, pack.old);
    if fetching != Some(pack.lang) {
        clear_leftover(data, pack, pack.part);
    }
}

/// Deletes a folder nobody needs any more; one the disk keeps is a warning, said once until it goes or changes.
fn clear_leftover(data: &Path, pack: &Pack, name: &'static str) {
    match clear(&root(data).join(name)) {
        Ok(()) => crate::logging::settled(name),
        Err(e) => {
            let message = format!("language pack {}: could not delete the leftover {name}: {e}", pack.lang);
            crate::logging::warn_changed("translation", name, message);
        }
    }
}

/// Deletes a folder; one that is not there is already gone.
fn clear(folder: &Path) -> Result<(), String> {
    match std::fs::remove_dir_all(folder) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("disk: {e}")),
        _ => Ok(()),
    }
}

/// Runs `attempt` until it is not refused any more, at most `tries` times.
fn patiently(tries: u32, mut attempt: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
    for _ in 1..tries {
        match attempt() {
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => std::thread::sleep(MOVE_PAUSE),
            done => return done,
        }
    }
    attempt()
}

fn move_folder(from: &Path, to: &Path) -> Result<(), String> {
    patiently(MOVE_TRIES, || std::fs::rename(from, to)).map_err(|e| format!("disk: {e}"))
}

/// Moves the pack out of its place in one step before deleting it, so an error always means it is still whole.
fn remove(data: &Path, pack: &Pack) -> Result<(), String> {
    let (dir, old) = (dir(data, pack), old_dir(data, pack));
    let _reads_done = READING.write_guard();
    if matches!(dir.try_exists(), Ok(false)) {
        return Ok(());
    }
    clear(&old)?;
    move_folder(&dir, &old)?;
    // The pack is gone either way; what the disk keeps now goes with the next sweep.
    clear_leftover(data, pack, pack.old);
    Ok(())
}

/// Deletes a pack on the user's press; the one being fetched is refused, since its fetch still writes there.
pub fn remove_on_request(data: &Path, pack: &Pack, fetching: Option<&str>) -> Result<(), String> {
    if fetching == Some(pack.lang) {
        return Err("busy: this pack is being fetched".into());
    }
    remove(data, pack)
}

/// Fetches the pack beside its final place and moves it there once every file matches; `stop` ends it early.
pub async fn fetch(
    data: &Path,
    pack: &Pack,
    base: &str,
    mut progress: impl FnMut(u64),
    stop: impl Future<Output = ()>,
) -> Result<(), String> {
    let part = part_dir(data, pack);
    remove(data, pack)?;
    clear(&part)?;
    let result = tokio::select! {
        result = fetch_into(&part, pack, base, &mut progress) => result,
        () = stop => Err("cancelled: stopped by the user".into()),
    };
    let result = result.and_then(|()| move_folder(&part, &dir(data, pack)));
    if result.is_err() {
        clear_leftover(data, pack, pack.part);
    }
    result
}

/// The file being unpacked into; it takes no more bytes than it should hold, whatever the packed ones claim.
struct Unpacked {
    file: std::fs::File,
    left: u64,
    hasher: Sha256,
    /// What the disk said, so its refusal is not taken for a damaged file.
    disk: Option<String>,
}

impl Unpacked {
    fn new(file: std::fs::File, size: u64) -> Self {
        Self { file, left: size, hasher: Sha256::new(), disk: None }
    }
}

impl Write for Unpacked {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if bytes.len() as u64 > self.left {
            return Err(std::io::Error::other("longer than it should be"));
        }
        self.file.write_all(bytes).inspect_err(|e| self.disk = Some(e.to_string()))?;
        self.hasher.update(bytes);
        self.left -= bytes.len() as u64;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.file.flush()
    }
}

/// Why a server refused a file: gone for good is told apart, since trying again would not help.
fn refusal(status: reqwest::StatusCode) -> String {
    match status.as_u16() {
        403 | 404 | 410 => format!("gone: the store answered {status}"),
        _ => format!("network: the store answered {status}"),
    }
}

async fn fetch_into(part: &Path, pack: &Pack, base: &str, progress: &mut impl FnMut(u64)) -> Result<(), String> {
    std::fs::create_dir_all(part).map_err(|e| format!("disk: {e}"))?;
    // Unpacked here and not by the client, which would hide how much of the file has come.
    let client = crate::net::client_builder()
        .no_gzip()
        .referer(false)
        .connect_timeout(STALL)
        .read_timeout(STALL)
        .build()
        .map_err(|e| format!("network: {e}"))?;
    let mut received = 0;
    for file in pack.files {
        let mut answer = client.get(address(base, pack, file)).send().await.map_err(|e| format!("network: {e}"))?;
        if !answer.status().is_success() {
            return Err(refusal(answer.status()));
        }
        let out = std::fs::File::create(part.join(file.name)).map_err(|e| format!("disk: {e}"))?;
        let mut out = flate2::write::GzDecoder::new(Unpacked::new(out, file.size));
        let not_it = |out: &mut Unpacked, e: std::io::Error| match out.disk.take() {
            Some(disk) => format!("disk: {disk}"),
            None => format!("checksum: {} does not unpack to the file Karasu expects: {e}", file.name),
        };
        let mut packed = 0;
        while let Some(chunk) = answer.chunk().await.map_err(|e| format!("network: {e}"))? {
            packed += chunk.len() as u64;
            if packed > file.packed {
                return Err(format!("checksum: {} is longer than it should be", file.name));
            }
            if let Err(e) = out.write_all(&chunk) {
                return Err(not_it(out.get_mut(), e));
            }
            received += chunk.len() as u64;
            progress(received);
        }
        if packed < file.packed {
            return Err(format!("network: {} ended early", file.name));
        }
        if let Err(e) = out.try_finish() {
            return Err(not_it(out.get_mut(), e));
        }
        let out = out.get_mut();
        let hash: String = std::mem::take(&mut out.hasher).finalize().iter().map(|b| format!("{b:02x}")).collect();
        if out.left > 0 || hash != file.sha256 {
            return Err(format!("checksum: {} is not the file Karasu expects", file.name));
        }
    }
    Ok(())
}

/// The bytes of one installed file, for the worker that runs the engine.
pub fn read(data: &Path, pack: &Pack, kind: &str) -> Result<Vec<u8>, String> {
    let file = pack.files.iter().find(|f| f.kind == kind).ok_or("disk: no such file")?;
    let _reading = READING.read_guard();
    std::fs::read(dir(data, pack).join(file.name)).map_err(|e| {
        crate::logging::warn("translation", format!("language pack {}: could not read {}: {e}", pack.lang, file.name));
        format!("disk: {e}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::{pending, ready};

    const HELLO: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    /// What the store holds for a file of these bytes.
    fn gz(bytes: &[u8]) -> Vec<u8> {
        let mut packed = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        packed.write_all(bytes).unwrap();
        packed.finish().unwrap()
    }

    /// Three files that unpack to "hello" and come in as many bytes as named.
    fn small(packed: usize) -> Pack {
        let file = |kind, name| PackFile { kind, name, size: 5, sha256: HELLO, packed: packed as u64 };
        let files = [file("model", "m.bin"), file("lex", "l.bin"), file("vocab", "v.spm")];
        Pack { lang: "xx", part: "xx.part", old: "xx.old", folder: "models/xx/run/exported", files: Box::leak(Box::new(files)) }
    }

    fn data(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("karasu-packs-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    /// Sparse files of the real sizes, which is all that being listed asks about.
    fn lay(folder: PathBuf, files: &[PackFile]) {
        std::fs::create_dir_all(&folder).unwrap();
        files.iter().for_each(|f| std::fs::File::create(folder.join(f.name)).unwrap().set_len(f.size).unwrap());
    }

    fn listed(data: &Path) -> Vec<&'static str> {
        on_disk(data).iter().map(|p| p.lang).collect()
    }

    /// A store on this machine that answers every address with the same bytes and notes what it was sent.
    fn store(head: &str, body: Vec<u8>) -> (String, std::sync::Arc<Mutex<Vec<String>>>) {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let (base, asked) = (format!("http://{}", listener.local_addr().unwrap()), std::sync::Arc::new(Mutex::new(Vec::new())));
        let (head, notes) = (format!("HTTP/1.1 {head}\r\nConnection: close\r\n\r\n"), asked.clone());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines().map_while(Result::ok);
                notes.guard().push(lines.by_ref().take_while(|l| !l.is_empty()).collect::<Vec<_>>().join("\n").to_lowercase());
                let _ = stream.write_all(&[head.as_bytes(), &body].concat());
            }
        });
        (base, asked)
    }

    fn ok(length: usize) -> String {
        format!("200 OK\r\nContent-Length: {length}")
    }

    #[tokio::test]
    async fn a_pack_is_fetched_packed_from_mozillas_folder_and_installed_unpacked() {
        let (packed, data) = (gz(b"hello"), data("ok"));
        let (pack, (base, asked)) = (small(packed.len()), store(&ok(packed.len()), packed.clone()));
        let mut last = 0;
        fetch(&data, &pack, &base, |n| last = n, pending()).await.unwrap();
        assert_eq!((last, pack.download()), (3 * packed.len() as u64, 3 * packed.len() as u64), "progress counts what is downloaded");
        let folder = "/models/xx/run/exported/";
        let host = base.trim_start_matches("http://");
        // All that is said: SECURITY.md promises nothing that names the reader or the app.
        let request = |name| format!("get {folder}{name} http/1.1\naccept: */*\nhost: {host}");
        assert_eq!(*asked.guard(), ["m.bin.gz", "l.bin.gz", "v.spm.gz"].map(request));
        assert!(installed(&data, &pack));
        assert_eq!(read(&data, &pack, "lex").unwrap(), b"hello");
        remove(&data, &pack).unwrap();
        assert!(!installed(&data, &pack));
        remove(&data, &pack).expect("removing twice is fine");
        assert_eq!(std::fs::read_dir(root(&data)).unwrap().count(), 0, "nothing stays");
    }

    #[tokio::test]
    async fn a_damaged_short_or_long_file_leaves_nothing_behind() {
        let good = gz(b"hello");
        let with = |at: usize| good.iter().enumerate().map(|(i, b)| if i == at { b ^ 0x10 } else { *b }).collect::<Vec<u8>>();
        let (n, bomb) = (good.len(), gz(&vec![0; 1 << 20]));
        for (name, body, claimed, packed, error) in [
            ("other", gz(b"jello"), n, n, "checksum"),
            ("damaged", with(12), n, n, "checksum"),
            ("its own sum", with(n - 6), n, n, "checksum"),
            ("no gzip", b"hello hello hello hello h".to_vec(), n, n, "checksum"),
            ("cut in the line", good[..12].to_vec(), n, n, "network"),
            ("cut in the store", good[..12].to_vec(), 12, n, "network"),
            ("cut, and the list says so", good[..12].to_vec(), 12, 12, "checksum"),
            ("one byte more", [&good[..], b"!"].concat(), n + 1, n, "checksum"),
            ("more, and the list says so", [&good[..], b"!!"].concat(), n + 2, n + 2, "checksum"),
            ("shorter unpacked", gz(b"hel"), gz(b"hel").len(), gz(b"hel").len(), "checksum"),
            ("longer unpacked", bomb.clone(), bomb.len(), bomb.len(), "checksum"),
        ] {
            let (data, pack) = (data(&name.replace([' ', ','], "-")), small(packed));
            let refused = fetch(&data, &pack, &store(&ok(claimed), body).0, |_| {}, pending()).await.expect_err(name);
            assert!(refused.starts_with(error), "{name}: {refused}");
            assert!(!installed(&data, &pack), "{name}");
            assert!(!part_dir(&data, &pack).exists(), "{name}");
        }
    }

    #[test]
    fn unpacking_never_writes_more_than_the_file_may_hold() {
        let folder = data("limit");
        std::fs::create_dir_all(&folder).unwrap();
        let mut out = Unpacked::new(std::fs::File::create(folder.join("f")).unwrap(), 5);
        assert!(out.write_all(&[0; 4096]).is_err());
        assert!(std::fs::metadata(folder.join("f")).unwrap().len() <= 5);
        assert!(out.disk.is_none(), "the file's fault and not the disk's");
    }

    #[tokio::test]
    async fn a_file_mozilla_took_away_is_told_apart_from_a_bad_line() {
        for (status, error) in [("404 Not Found", "gone"), ("410 Gone", "gone"), ("403 Forbidden", "gone"), ("500 Oops", "network"), ("429 Slow Down", "network")] {
            let (data, pack) = (data(&status[..3]), small(25));
            let refused = fetch(&data, &pack, &store(&format!("{status}\r\nContent-Length: 0"), vec![]).0, |_| {}, pending()).await.unwrap_err();
            assert!(refused.starts_with(error) && refused.contains(&status[..3]), "{status}: {refused}");
            assert!(!part_dir(&data, &pack).exists(), "{status}");
        }
    }

    /// The HTTP client unpacks such an answer by itself unless told not to, and the hash would then meet an unpacked file.
    #[tokio::test]
    async fn a_server_that_calls_the_packing_an_encoding_changes_nothing() {
        let (packed, data) = (gz(b"hello"), data("encoding"));
        let pack = small(packed.len());
        let base = store(&format!("{}\r\nContent-Encoding: gzip", ok(packed.len())), packed).0;
        fetch(&data, &pack, &base, |_| {}, pending()).await.unwrap();
        assert!(installed(&data, &pack));
    }

    /// The weekly check asks for the addresses in this list, and the app takes only what is compiled in here.
    #[test]
    fn the_list_of_packs_names_the_files_and_addresses_the_app_uses() {
        let list = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../packaging/bergamot/packs.json")).unwrap();
        let list: serde_json::Value = serde_json::from_str(&list).unwrap();
        let compiled_in = |p: &'static Pack| {
            p.files.iter().map(|f| {
                serde_json::json!({
                    "lang": p.lang, "kind": f.kind, "name": f.name, "size": f.size, "sha256": f.sha256,
                    "packed": f.packed, "source": address(STORE, p, f),
                })
            })
        };
        assert_eq!(PACKS.iter().flat_map(compiled_in).collect::<Vec<_>>(), *list["files"].as_array().unwrap());
    }

    #[tokio::test]
    async fn a_server_that_is_not_there_is_a_network_error() {
        let refused = fetch(&data("nobody"), &small(25), "http://127.0.0.1:9", |_| {}, pending()).await.unwrap_err();
        assert!(refused.starts_with("network"), "{refused}");
    }

    #[tokio::test]
    async fn a_stopped_fetch_says_so_and_leaves_nothing_behind() {
        let (data, pack) = (data("stop"), small(25));
        let refused = fetch(&data, &pack, &store(&ok(25), gz(b"hello")).0, |_| {}, ready(())).await.unwrap_err();
        assert!(refused.starts_with("cancelled"), "{refused}");
        assert!(!installed(&data, &pack));
        assert!(!part_dir(&data, &pack).exists());
    }

    #[tokio::test]
    async fn a_page_opened_during_a_fetch_sees_how_far_it_is_and_gets_its_result() {
        let fetches = Fetches::new();
        assert!(fetches.follow("de").await.is_none() && fetches.received("de").is_none(), "nothing runs");
        let running = fetches.begin("de").unwrap();
        assert_eq!(fetches.received("de"), Some(0));
        running.received(7);
        assert_eq!((fetches.received("de"), fetches.received("es")), (Some(7), None));
        assert!(fetches.follow("es").await.is_none(), "another language has nothing to wait for");
        assert!(fetches.begin("es").err().unwrap().starts_with("busy"), "one at a time");
        let (first, second, ()) = tokio::join!(fetches.follow("de"), fetches.follow("de"), async {
            tokio::task::yield_now().await;
            running.end(&Err("network: gone".into()));
        });
        assert_eq!((first, second), (Some(Err("network: gone".into())), Some(Err("network: gone".into()))));
        assert!(fetches.received("de").is_none(), "and there is room again");
        let given_up = fetches.begin("es").unwrap();
        let (told, ()) = tokio::join!(fetches.follow("es"), async {
            tokio::task::yield_now().await;
            drop(given_up);
        });
        assert!(told.unwrap().is_err(), "one that ends without a word is no pack");
        fetches.begin("de").unwrap();
    }

    #[test]
    fn the_pack_being_fetched_is_refused_and_its_folder_stays() {
        let data = data("busy");
        let (de, es) = (pack("de").unwrap(), pack("es").unwrap());
        lay(part_dir(&data, de), &de.files[..1]);
        lay(dir(&data, es), es.files);
        let refused = remove_on_request(&data, de, Some("de")).unwrap_err();
        assert!(refused.starts_with("busy"), "{refused}");
        remove_on_request(&data, es, Some("de")).unwrap();
        assert!(listed(&data).is_empty(), "another pack can go meanwhile");
        assert!(part_dir(&data, de).join(de.files[0].name).exists(), "the fetch still writes here");
    }

    #[test]
    fn a_pack_the_disk_does_not_give_up_stays_whole() {
        let (data, de) = (data("stuck"), pack("de").unwrap());
        lay(dir(&data, de), de.files);
        // A file where the pack should be moved to cannot be cleared as a folder on any platform.
        std::fs::write(old_dir(&data, de), b"in the way").unwrap();
        let refused = remove_on_request(&data, de, None).unwrap_err();
        assert!(refused.starts_with("disk"), "{refused}");
        assert_eq!(listed(&data), ["de"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_removal_that_stops_half_way_leaves_no_broken_pack_and_its_rest_goes_later() {
        use std::os::unix::fs::PermissionsExt;
        let (data, de) = (data("half"), pack("de").unwrap());
        lay(dir(&data, de), de.files);
        let stuck = |folder: PathBuf, mode| std::fs::set_permissions(folder.join("stuck"), std::fs::Permissions::from_mode(mode));
        std::fs::create_dir(dir(&data, de).join("stuck")).unwrap();
        std::fs::write(dir(&data, de).join("stuck/file"), b"x").unwrap();
        stuck(dir(&data, de), 0o555).unwrap();
        let removed = remove_on_request(&data, de, None);
        let _ = stuck(dir(&data, de), 0o755).or_else(|_| stuck(old_dir(&data, de), 0o755));
        assert_eq!((removed, listed(&data)), (Ok(()), vec![]), "gone, though the disk kept a part");
        sweep(&data, None);
        assert_eq!(std::fs::read_dir(root(&data)).unwrap().count(), 0, "and the rest goes by itself");
    }

    /// Windows moves no folder with an open file in it, so a removal that did not wait would fail on Karasu's own read.
    #[cfg(unix)]
    #[test]
    fn a_pack_being_read_is_removed_once_the_read_is_done() {
        let (data, pack) = (data("reading"), small(25));
        lay(dir(&data, &pack), &pack.files[1..]);
        let pipe = dir(&data, &pack).join("m.bin");
        assert!(std::process::Command::new("mkfifo").arg(&pipe).status().unwrap().success());
        std::thread::scope(|s| {
            let reading = s.spawn(|| read(&data, &pack, "model"));
            // Opening the pipe returns once the read has opened its other end, which then waits for the bytes.
            let mut bytes = std::fs::OpenOptions::new().write(true).open(&pipe).unwrap();
            let removing = s.spawn(|| remove(&data, &pack));
            std::thread::sleep(Duration::from_millis(150));
            let waited = pipe.exists();
            bytes.write_all(b"hello").unwrap();
            drop(bytes);
            assert_eq!(reading.join().unwrap().unwrap(), b"hello");
            removing.join().unwrap().unwrap();
            assert!(waited, "removed under the read");
        });
        assert_eq!(std::fs::read_dir(root(&data)).unwrap().count(), 0);
    }

    #[test]
    fn a_move_refused_for_a_moment_is_tried_again_and_one_refused_for_good_is_an_error() {
        use std::io::{Error, ErrorKind};
        let run = |tries, refused: u32, kind| {
            let mut asked = 0;
            let result = patiently(tries, || {
                asked += 1;
                if asked <= refused { Err(Error::from(kind)) } else { Ok(()) }
            });
            (result.is_ok(), asked)
        };
        assert_eq!(run(5, 3, ErrorKind::PermissionDenied), (true, 4), "a scanner let go");
        assert_eq!(run(3, 9, ErrorKind::PermissionDenied), (false, 3), "somebody keeps it");
        assert_eq!(run(1, 9, ErrorKind::PermissionDenied), (false, 1));
        assert_eq!(run(5, 9, ErrorKind::NotFound), (false, 1), "waiting does not bring a folder back");
    }

    #[test]
    fn leftovers_of_every_pack_go_but_a_running_fetch_keeps_its_folder() {
        let data = data("sweep");
        let (de, es) = (pack("de").unwrap(), pack("es").unwrap());
        lay(dir(&data, es), es.files);
        for folder in [part_dir(&data, de), old_dir(&data, de), part_dir(&data, es), old_dir(&data, es)] {
            lay(folder, &de.files[1..]);
        }
        sweep(&data, Some("de"));
        assert!(part_dir(&data, de).join(de.files[1].name).exists(), "being fetched");
        assert!(![old_dir(&data, de), part_dir(&data, es), old_dir(&data, es)].iter().any(|f| f.exists()));
        sweep(&data, None);
        assert!(!part_dir(&data, de).exists(), "no fetch runs any more");
        assert_eq!(listed(&data), ["es"], "a whole pack is no leftover");
    }

    /// The warnings about one language, from the ring that holds warnings and errors alone.
    fn warned(lang: &str) -> Vec<String> {
        let about = format!("language pack {lang}:");
        crate::logging::problem_entries().into_iter().map(|e| e.message).filter(|m| m.starts_with(&about)).collect()
    }

    #[test]
    fn a_leftover_that_stays_is_named_once_until_it_goes() {
        let data = data("logged");
        let pack = Pack { lang: "logged", part: "logged.part", old: "logged.old", ..small(25) };
        std::fs::create_dir_all(root(&data)).unwrap();
        // A file under the folder's name cannot be deleted as a folder on any platform.
        let blocked = root(&data).join("logged.old");
        std::fs::write(&blocked, b"in the way").unwrap();
        for _ in 0..3 {
            sweep_pack(&data, &pack, None);
        }
        let said = warned("logged");
        assert_eq!(said.len(), 1, "a title opened three times says it once: {said:?}");
        assert!(said[0].contains("logged.old") && said[0].contains("disk: "), "{said:?}");
        std::fs::write(root(&data).join("logged.part"), b"in the way").unwrap();
        sweep_pack(&data, &pack, Some("logged"));
        assert_eq!(warned("logged").len(), 1, "a running fetch's folder is not touched");
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("logged").len(), 2, "the other folder is another fact");
        std::fs::remove_file(&blocked).unwrap();
        sweep_pack(&data, &pack, None);
        std::fs::write(&blocked, b"in the way again").unwrap();
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("logged").len(), 3, "gone and back is new");
    }

    #[cfg(unix)]
    #[test]
    fn a_removal_that_stops_half_way_says_what_stayed_and_a_new_reason_is_said_again() {
        use std::os::unix::fs::PermissionsExt;
        let data = data("halflog");
        let pack = Pack { lang: "halflog", part: "halflog.part", old: "halflog.old", ..small(25) };
        let stuck = dir(&data, &pack).join("stuck");
        std::fs::create_dir_all(&stuck).unwrap();
        std::fs::write(stuck.join("file"), b"x").unwrap();
        std::fs::set_permissions(&stuck, std::fs::Permissions::from_mode(0o555)).unwrap();
        remove_on_request(&data, &pack, None).unwrap();
        let old = old_dir(&data, &pack);
        if !old.exists() {
            return; // Root deletes what it likes, as in the release container.
        }
        assert_eq!(warned("halflog").len(), 1, "{:?}", warned("halflog"));
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("halflog").len(), 1, "the sweep right after adds nothing");
        std::fs::set_permissions(old.join("stuck"), std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::remove_dir_all(&old).unwrap();
        std::fs::write(&old, b"in the way").unwrap();
        sweep_pack(&data, &pack, None);
        assert_eq!(warned("halflog").len(), 2, "another reason: {:?}", warned("halflog"));
    }

    /// Both files name the commit they were built from, and the recipe holds the hashes its build has to reach.
    #[test]
    fn the_notices_and_the_recipe_describe_the_engine_that_ships() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let read = |path: &str| std::fs::read(root.join(path)).unwrap_or_else(|e| panic!("{path}: {e}"));
        let text = |path: &str| String::from_utf8(read(path)).unwrap();
        let (notices, sums) = (text("THIRD-PARTY-NOTICES.md"), text("packaging/bergamot/SHA256SUMS"));
        for file in ["bergamot-translator.wasm", "bergamot-translator.js"] {
            let engine = read(&format!("public/bergamot/{file}"));
            let hash: String = Sha256::digest(&engine).iter().map(|b| format!("{b:02x}")).collect();
            assert!(sums.lines().any(|l| l == format!("{hash}  {file}")), "the recipe builds another {file} than {hash}");
            assert!(notices.contains(&hash), "THIRD-PARTY-NOTICES.md names another {file} than {hash}");
        }
        let engine = read("public/bergamot/bergamot-translator.wasm");
        let texts = engine.split(|b| *b == 0).filter_map(|t| std::str::from_utf8(t).ok());
        let commit = |t: &&str| t.get(8..11) == Some(" 20") && t[..8].bytes().all(|b| b.is_ascii_hexdigit());
        let built_from = &texts.into_iter().find(commit).expect("a commit and its date")[..8];
        let source = format!("[{built_from}](https://github.com/mozilla/translations/tree/{built_from}");
        assert!(notices.contains(&source), "THIRD-PARTY-NOTICES.md names another source than {built_from}");
        assert!(text("public/bergamot/bergamot-translator.js").contains(&format!("+{built_from}\"")), "the two files differ in source");
        let recipe = text("packaging/bergamot/build.sh");
        assert!(recipe.contains(&format!("commit={built_from}")), "the recipe builds another source than {built_from}");
    }

    #[test]
    fn only_a_whole_pack_is_listed_and_a_leftover_is_not() {
        let data = data("listed");
        assert!(on_disk(&data).is_empty(), "no folder at all");
        let (de, es) = (pack("de").unwrap(), pack("es").unwrap());
        lay(dir(&data, de), de.files);
        lay(dir(&data, es), &es.files[..2]);
        lay(part_dir(&data, es), es.files);
        assert_eq!(listed(&data), ["de"]);
        remove(&data, de).unwrap();
        assert!(on_disk(&data).is_empty());
    }
}
