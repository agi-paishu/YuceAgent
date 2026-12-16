import {
  HUMANOID_JOINT_NAMES,
  type HumanoidJointName,
  type ImportedAssetSummary,
} from '../types';

const JOINT_ALIASES: Record<HumanoidJointName, string[]> = {
  head: ['head', 'neck_joint_2', 'DEF-head', 'mixamorigHead', 'J_Bip_C_Head', 'vrmhumanoid_head'],
  neck: ['neck', 'neck_joint_1', 'DEF-neck', 'mixamorigNeck', 'J_Bip_C_Neck', 'vrmhumanoid_neck'],
  chest: ['chest', 'upperchest', 'spine2', 'spine_02', 'spine_03', 'torso_joint_3', 'DEF-spine.003', 'mixamorigSpine2', 'J_Bip_C_Chest', 'J_Bip_C_UpperChest', 'vrmhumanoid_chest', 'vrmhumanoid_upperChest'],
  torso: ['torso', 'spine1', 'spine_01', 'spine_02', 'torso_joint_2', 'DEF-spine.002', 'mixamorigSpine1', 'J_Bip_C_Spine1'],
  abdomen: ['abdomen', 'body', 'spine', 'torso_joint_1', 'DEF-spine.001', 'mixamorigSpine', 'J_Bip_C_Spine', 'vrmhumanoid_spine'],
  waist: ['hips', 'pelvis', 'abdomen', 'spine', 'spine_01', 'torso_joint_1', 'DEF-spine', 'mixamorigHips', 'J_Bip_C_Hips', 'vrmhumanoid_hips'],
  leftShoulder: ['leftshoulder', 'shoulderl', 'shoulder.L', 'clavicle_l', 'clavicle.L', 'DEF-shoulder.L', 'mixamorigLeftShoulder', 'J_Bip_L_Shoulder', 'vrmhumanoid_leftShoulder'],
  leftUpperArm: ['leftarm', 'leftupperarm', 'upperarml', 'armupl', 'arm_joint_L_1', 'Skeleton_arm_joint_L__4_', 'upper_arm.L', 'arm.L', 'DEF-upper_arm.L', 'mixamorigLeftArm', 'J_Bip_L_UpperArm', 'vrmhumanoid_leftUpperArm'],
  rightShoulder: ['rightshoulder', 'shoulderr', 'shoulder.R', 'clavicle_r', 'clavicle.R', 'DEF-shoulder.R', 'mixamorigRightShoulder', 'J_Bip_R_Shoulder', 'vrmhumanoid_rightShoulder'],
  rightUpperArm: ['rightarm', 'rightupperarm', 'upperarmr', 'armupr', 'arm_joint_R_1', 'Skeleton_arm_joint_R', 'upper_arm.R', 'arm.R', 'DEF-upper_arm.R', 'mixamorigRightArm', 'J_Bip_R_UpperArm', 'vrmhumanoid_rightUpperArm'],
  leftElbow: ['leftforearm', 'leftlowerarm', 'lowerarml', 'armlowl', 'arm_joint_L_2', 'Skeleton_arm_joint_L__3_', 'forearm.L', 'lower_arm.L', 'DEF-forearm.L', 'DEF-lower_arm.L', 'mixamorigLeftForeArm', 'J_Bip_L_LowerArm', 'vrmhumanoid_leftLowerArm'],
  rightElbow: ['rightforearm', 'rightlowerarm', 'lowerarmr', 'armlowr', 'arm_joint_R_2', 'Skeleton_arm_joint_R__2_', 'forearm.R', 'lower_arm.R', 'DEF-forearm.R', 'DEF-lower_arm.R', 'mixamorigRightForeArm', 'J_Bip_R_LowerArm', 'vrmhumanoid_rightLowerArm'],
  leftWrist: ['leftwrist', 'wristl', 'lefthand', 'handl', 'hand.L', 'palm1l', 'palm2l', 'palm3l', 'arm_joint_L_3', 'Skeleton_arm_joint_L__2_', 'DEF-hand.L', 'mixamorigLeftHand', 'J_Bip_L_Hand', 'vrmhumanoid_leftHand'],
  rightWrist: ['rightwrist', 'wristr', 'righthand', 'handr', 'hand.R', 'palm1r', 'palm2r', 'palm3r', 'arm_joint_R_3', 'Skeleton_arm_joint_R__3_', 'DEF-hand.R', 'mixamorigRightHand', 'J_Bip_R_Hand', 'vrmhumanoid_rightHand'],
  leftThumb: ['leftthumb', 'lefthandthumb1', 'thumbl', 'thumb1l', 'thumb_01_l', 'thumb.01.L', 'thumb1.L', 'mixamorigLeftHandThumb1', 'J_Bip_L_Thumb1', 'vrmhumanoid_leftThumbProximal'],
  rightThumb: ['rightthumb', 'righthandthumb1', 'thumbr', 'thumb1r', 'thumb_01_r', 'thumb.01.R', 'thumb1.R', 'mixamorigRightHandThumb1', 'J_Bip_R_Thumb1', 'vrmhumanoid_rightThumbProximal'],
  leftIndex: ['leftindex', 'lefthandindex1', 'indexl', 'index1l', 'fingerl', 'fingersl', 'index_01_l', 'index.01.L', 'index1.L', 'mixamorigLeftHandIndex1', 'J_Bip_L_Index1', 'vrmhumanoid_leftIndexProximal'],
  rightIndex: ['rightindex', 'righthandindex1', 'indexr', 'index1r', 'fingerr', 'fingersr', 'index_01_r', 'index.01.R', 'index1.R', 'mixamorigRightHandIndex1', 'J_Bip_R_Index1', 'vrmhumanoid_rightIndexProximal'],
  leftMiddle: ['leftmiddle', 'lefthandmiddle1', 'middlel', 'middle1l', 'middle_01_l', 'middle.01.L', 'middle1.L', 'mixamorigLeftHandMiddle1', 'J_Bip_L_Middle1', 'vrmhumanoid_leftMiddleProximal'],
  rightMiddle: ['rightmiddle', 'righthandmiddle1', 'middler', 'middle1r', 'middle_01_r', 'middle.01.R', 'middle1.R', 'mixamorigRightHandMiddle1', 'J_Bip_R_Middle1', 'vrmhumanoid_rightMiddleProximal'],
  leftRing: ['leftring', 'lefthandring1', 'ringl', 'ring1l', 'ring_01_l', 'ring.01.L', 'ring1.L', 'mixamorigLeftHandRing1', 'J_Bip_L_Ring1', 'vrmhumanoid_leftRingProximal'],
  rightRing: ['rightring', 'righthandring1', 'ringr', 'ring1r', 'ring_01_r', 'ring.01.R', 'ring1.R', 'mixamorigRightHandRing1', 'J_Bip_R_Ring1', 'vrmhumanoid_rightRingProximal'],
  leftPinky: ['leftpinky', 'lefthandpinky1', 'pinkyl', 'pinky1l', 'little1l', 'pinky_01_l', 'pinky.01.L', 'pinky1.L', 'mixamorigLeftHandPinky1', 'J_Bip_L_Little1', 'vrmhumanoid_leftLittleProximal'],
  rightPinky: ['rightpinky', 'righthandpinky1', 'pinkyr', 'pinky1r', 'little1r', 'pinky_01_r', 'pinky.01.R', 'pinky1.R', 'mixamorigRightHandPinky1', 'J_Bip_R_Little1', 'vrmhumanoid_rightLittleProximal'],
  leftHip: ['leftupleg', 'leftupperleg', 'upperlegl', 'legupl', 'leg_joint_L_1', 'thigh.L', 'upper_leg.L', 'DEF-thigh.L', 'DEF-upper_leg.L', 'mixamorigLeftUpLeg', 'J_Bip_L_UpperLeg', 'vrmhumanoid_leftUpperLeg'],
  rightHip: ['rightupleg', 'rightupperleg', 'upperlegr', 'legupr', 'leg_joint_R_1', 'thigh.R', 'upper_leg.R', 'DEF-thigh.R', 'DEF-upper_leg.R', 'mixamorigRightUpLeg', 'J_Bip_R_UpperLeg', 'vrmhumanoid_rightUpperLeg'],
  leftKnee: ['leftleg', 'leftlowerleg', 'lowerlegl', 'leglowl', 'leg_joint_L_2', 'calf_l', 'calf.L', 'shin.L', 'lower_leg.L', 'DEF-shin.L', 'DEF-lower_leg.L', 'mixamorigLeftLeg', 'J_Bip_L_LowerLeg', 'vrmhumanoid_leftLowerLeg'],
  rightKnee: ['rightleg', 'rightlowerleg', 'lowerlegr', 'leglowr', 'leg_joint_R_2', 'calf_r', 'calf.R', 'shin.R', 'lower_leg.R', 'DEF-shin.R', 'DEF-lower_leg.R', 'mixamorigRightLeg', 'J_Bip_R_LowerLeg', 'vrmhumanoid_rightLowerLeg'],
  leftAnkle: ['leftfoot', 'footl', 'foot.L', 'leg_joint_L_3', 'DEF-foot.L', 'mixamorigLeftFoot', 'J_Bip_L_Foot', 'vrmhumanoid_leftFoot'],
  rightAnkle: ['rightfoot', 'footr', 'foot.R', 'leg_joint_R_3', 'DEF-foot.R', 'mixamorigRightFoot', 'J_Bip_R_Foot', 'vrmhumanoid_rightFoot'],
  leftToe: ['lefttoe', 'toel', 'toebasel', 'ball_l', 'ball.L', 'toe.L', 'leg_joint_L_5', 'DEF-toe.L', 'mixamorigLeftToeBase', 'J_Bip_L_ToeBase', 'vrmhumanoid_leftToes'],
  rightToe: ['righttoe', 'toer', 'toebaser', 'ball_r', 'ball.R', 'toe.R', 'leg_joint_R_5', 'DEF-toe.R', 'mixamorigRightToeBase', 'J_Bip_R_ToeBase', 'vrmhumanoid_rightToes'],
};

const normalizeBoneName = (value: string) =>
  value.toLowerCase().replace(/[\s_.:-]+/g, '');

const NON_DEFORMING_HELPER_BONES = new Set([
  'ptl',
  'ptr',
  'poletargetl',
  'poletargetr',
  'polel',
  'poler',
  'iktargetl',
  'iktargetr',
  'ikpolel',
  'ikpoler',
  'hipsctrl',
  'leftfootctrl',
  'leftheelroll',
  'lefttoeroll',
  'leftfootik',
  'leftfootrollctrl',
  'leftkneectrl',
  'rightfootctrl',
  'rightheelroll',
  'righttoeroll',
  'rightfootik',
  'rightfootrollctrl',
  'rightkneectrl',
].map(normalizeBoneName));

export const mapBoneNamesToHumanoidJoints = (boneNames: string[]) => {
  const normalized = boneNames
    .map(name => ({
      original: name,
      normalized: normalizeBoneName(name),
    }))
    .filter(item => !NON_DEFORMING_HELPER_BONES.has(item.normalized));
  const usedBones = new Set<string>();

  return HUMANOID_JOINT_NAMES.reduce((mapping, jointName) => {
    const aliases = JOINT_ALIASES[jointName].map(normalizeBoneName);
    const exactMatch = normalized.find(item => !usedBones.has(item.original) && aliases.includes(item.normalized));
    const matched = exactMatch || normalized.find(item => !usedBones.has(item.original) && aliases.some(alias => item.normalized.includes(alias)));
    if (matched) {
      mapping[jointName] = matched.original;
      usedBones.add(matched.original);
    }
    return mapping;
  }, {} as Partial<Record<HumanoidJointName, string>>);
};

export const summarizeImportedRig = (name: string, boneNames: string[], kind: 'actor' | 'prop' = 'actor'): ImportedAssetSummary => {
  const mapping = mapBoneNamesToHumanoidJoints(boneNames);
  const mappedJoints = HUMANOID_JOINT_NAMES.filter(jointName => Boolean(mapping[jointName]));
  const missingJoints = HUMANOID_JOINT_NAMES.filter(jointName => !mapping[jointName]);
  return {
    name,
    kind: mappedJoints.length >= 12 ? kind : 'prop',
    mappedJoints,
    missingJoints,
  };
};
